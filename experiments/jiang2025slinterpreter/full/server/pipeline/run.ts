// Orchestrates process 1 (prepare + initial prediction) and the backend half of
// process 3 (modify -> train -> predict -> evaluate), and stores versions.
import fs from 'node:fs';
import path from 'node:path';
import type {
  InterpretivePath, KG, MetapathStat, MetapathStrategy, MetapathSummary, MetricRow, PipelineStep, PredictionRow,
  SLGraph, VersionData, VersionSummary,
} from '../../shared/types.ts';
import { generate } from '../data/generate.ts';
import { trainModel, type TrainedModel } from '../gnn/rgcn.ts';
import { translateDescriptions } from '../model/describe.ts';
import { composeGeneFeatures, composeKnowledgeGraph, pairKey, splitPairs, type Split } from './compose.ts';
import { evaluate } from './evaluate.ts';
import { extractSequenceFeatures } from './kmer.ts';
import { applyStrategy, edgesToRemove } from './modify.ts';
import { orient, predict, projectGenes } from './predict.ts';
import { PathExplainer } from './paths.ts';

const DATA = path.resolve(process.cwd(), 'data');
const RAW = path.join(DATA, 'raw');
const VERSIONS = path.join(DATA, 'versions');
const STATE = path.join(DATA, 'state.json');

export interface Inputs {
  sl: SLGraph; // sl_graph_1
  proteinKg: KG; // protein_kg_1
  sequences: Record<string, string>; // gene_sequences_1*
  descriptions: Record<string, string>; // gene_descriptions_1*
}

export interface Version {
  summary: VersionSummary;
  kg: KG; // knowledge_graph_n
  model: TrainedModel; // trained_model_n
  predictions: PredictionRow[]; // predictions_n
  paths: Record<string, InterpretivePath[]>; // interpretive_paths_n*
  embedding: Record<string, [number, number]>;
}

interface Base {
  split: Split;
  geneFeatures: Record<string, number[]>; // gene_features_1*
  sequenceFeatures: Record<string, number[]>;
  descriptionFeatures: Record<string, number[]>;
  descSource: 'model' | 'fallback' | 'cache';
  activeVersion: number | null;
}

export const P1_STEPS: Omit<PipelineStep, 'status'>[] = [
  { key: 'compose_kg', label: 'Merge SL graph and protein KG', actor: 'tool_1 compose' },
  { key: 'kmer', label: 'Extract k-mer sequence features', actor: 'tool_1 extract' },
  { key: 'describe', label: 'Embed gene descriptions', actor: 'model_1 translate' },
  { key: 'compose_feat', label: 'Combine gene features', actor: 'tool_1 compose' },
  { key: 'train', label: 'Train GNN', actor: 'model_2 train' },
  { key: 'predict', label: 'Predict partners + interpretive paths', actor: 'model_2 predict' },
  { key: 'evaluate', label: 'Evaluate performance', actor: 'tool_1 evaluate' },
];
const P3_STEPS: Omit<PipelineStep, 'status'>[] = [
  { key: 'modify', label: 'Prune knowledge graph', actor: 'tool_1 modify' },
  { key: 'train', label: 'Retrain GNN', actor: 'model_2 train' },
  { key: 'predict', label: 'Predict partners + interpretive paths', actor: 'model_2 predict' },
  { key: 'evaluate', label: 'Evaluate performance', actor: 'tool_1 evaluate' },
];

export class Store {
  inputs!: Inputs;
  base: Base | null = null;
  versions = new Map<number, Version>();
  job: { kind: 'prepare' | 'retrain'; steps: PipelineStep[]; running: boolean; error?: string; log: string[]; resultVersion?: number } | null = null;

  load() {
    if (!fs.existsSync(path.join(RAW, 'sl_graph.json'))) {
      const g = generate();
      fs.mkdirSync(RAW, { recursive: true });
      fs.writeFileSync(path.join(RAW, 'sl_graph.json'), JSON.stringify(g.sl));
      fs.writeFileSync(path.join(RAW, 'protein_kg.json'), JSON.stringify(g.kg));
      fs.writeFileSync(path.join(RAW, 'gene_sequences.json'), JSON.stringify(g.sequences));
      fs.writeFileSync(path.join(RAW, 'gene_descriptions.json'), JSON.stringify(g.descriptions));
    }
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8'));
    this.inputs = { sl: read('sl_graph.json'), proteinKg: read('protein_kg.json'), sequences: read('gene_sequences.json'), descriptions: read('gene_descriptions.json') };
    if (fs.existsSync(STATE)) {
      this.base = JSON.parse(fs.readFileSync(STATE, 'utf8'));
      if (fs.existsSync(VERSIONS))
        for (const f of fs.readdirSync(VERSIONS)) {
          const v: Version = JSON.parse(fs.readFileSync(path.join(VERSIONS, f), 'utf8'));
          this.versions.set(v.summary.id, v);
        }
      if (this.versions.size === 0) this.base = null;
    }
  }

  private saveBase() {
    fs.writeFileSync(STATE, JSON.stringify(this.base));
  }
  private saveVersion(v: Version) {
    fs.mkdirSync(VERSIONS, { recursive: true });
    fs.writeFileSync(path.join(VERSIONS, `v${v.summary.id}.json`), JSON.stringify(v));
    this.versions.set(v.summary.id, v);
  }

  get active(): Version | null {
    return this.base?.activeVersion != null ? this.versions.get(this.base.activeVersion) ?? null : null;
  }
  version(id?: number): Version {
    const v = id != null ? this.versions.get(id) : this.active;
    if (!v) throw new Error(`version ${id} not found`);
    return v;
  }
  setActive(id: number) {
    if (!this.base || !this.versions.has(id)) throw new Error('unknown version');
    this.base.activeVersion = id;
    this.saveBase();
  }

  private startJob(kind: 'prepare' | 'retrain', steps: Omit<PipelineStep, 'status'>[]) {
    if (this.job?.running) throw new Error('a pipeline job is already running');
    this.job = { kind, steps: steps.map((s) => ({ ...s, status: 'pending' })), running: true, log: [] };
    return this.job;
  }

  private async step<T>(key: string, fn: () => Promise<T> | T, detail?: (r: T) => string): Promise<T> {
    const s = this.job!.steps.find((x) => x.key === key)!;
    s.status = 'running';
    try {
      const r = await fn();
      s.status = 'done';
      if (detail) s.detail = detail(r);
      return r;
    } catch (e) {
      s.status = 'error';
      s.detail = (e as Error).message;
      throw e;
    }
  }

  /** Shared tail of process 1 and process 3: model_2 train -> model_2 predict -> tool_1 evaluate. */
  private async trainPredictEvaluate(kg: KG, base: Base) {
    const { sl } = this.inputs;
    const forbid = new Set(sl.pairs.map((p) => pairKey(p.a, p.b)));
    const model = await this.step(
      'train',
      () =>
        trainModel(kg, base.geneFeatures, base.split.train.map((p) => [p.a, p.b]), forbid, {
          onEpoch: (e, l) => {
            const s = this.job!.steps.find((x) => x.key === 'train')!;
            s.detail = `epoch ${e + 1} · loss ${l.toFixed(3)}`;
          },
        }),
      (m) => `final loss ${m.lossHistory.at(-1)!.toFixed(3)}`,
    );
    const pred = await this.step('predict', () => predict(kg, model, sl, base.split), (r) => `${r.predictions.length} ranked rows, ${Object.keys(r.paths).length} explained pairs`);
    const performance = await this.step('evaluate', () => evaluate(model, sl, base.split), (m) => m.map((x) => `${x.metric} ${x.value.toFixed(2)}`).slice(0, 2).join(' · '));
    return { model, predictions: pred.predictions, paths: pred.paths, performance };
  }

  private nextId() {
    return this.versions.size ? Math.max(...this.versions.keys()) + 1 : 1;
  }

  private summarize(id: number, parentId: number | null, kg: KG, model: TrainedModel, performance: MetricRow[], strategy: MetapathStrategy | null, note: string, removed: number): VersionSummary {
    return {
      id, parentId, createdAt: new Date().toISOString(), strategy, note, removedEdges: removed, kgEdges: kg.edges.length, performance,
      relationWeights: Object.fromEntries(model.relations.map((r, i) => [r, model.relationWeights[i]])),
    };
  }

  /** Process 1. */
  async prepare(force = false) {
    if (this.base && !force) return;
    const job = this.startJob('prepare', P1_STEPS);
    try {
      const { sl, proteinKg, sequences, descriptions } = this.inputs;
      const split = splitPairs(sl);
      const kg = await this.step('compose_kg', () => composeKnowledgeGraph(proteinKg, split), (k) => `${k.nodes.length} nodes, ${k.edges.length} edges (${split.train.length} train / ${split.test.length} held-out SL pairs)`);
      const seqF = await this.step('kmer', () => extractSequenceFeatures(sequences, 3), (f) => `${Object.keys(f).length} genes × 64 3-mers`);
      const desc = await this.step('describe', () => translateDescriptions(descriptions, path.join(DATA, 'cache'), (m) => job.log.push(m)), (r) => `${Object.keys(r.features).length} genes × 16 axes (${r.source})`);
      const geneFeatures = await this.step('compose_feat', () => composeGeneFeatures(seqF, desc.features), (f) => `${Object.values(f)[0].length}-d vectors`);
      const base: Base = { split, geneFeatures, sequenceFeatures: seqF, descriptionFeatures: desc.features, descSource: desc.source, activeVersion: null };
      const r = await this.trainPredictEvaluate(kg, base);
      // starting over discards old versions
      this.versions.clear();
      if (fs.existsSync(VERSIONS)) fs.rmSync(VERSIONS, { recursive: true });
      const v: Version = { summary: this.summarize(1, null, kg, r.model, r.performance, null, 'Initial model', 0), kg, model: r.model, predictions: r.predictions, paths: r.paths, embedding: projectGenes(r.model, sl.genes) };
      this.saveVersion(v);
      base.activeVersion = 1;
      this.base = base;
      this.saveBase();
      job.resultVersion = 1;
    } catch (e) {
      job.error = (e as Error).message;
    } finally {
      job.running = false;
    }
  }

  /** Process 3 backend: tool_1 modify -> model_2 train -> model_2 predict -> tool_1 evaluate. */
  async retrain(fromId: number, strategy: MetapathStrategy, note: string) {
    if (!this.base) throw new Error('run data preparation first');
    const parent = this.version(fromId);
    const job = this.startJob('retrain', P3_STEPS);
    const base = this.base;
    (async () => {
      try {
        const mod = await this.step('modify', () => applyStrategy(parent.kg, strategy, Object.values(parent.paths).flat()), (m) => `removed ${m.removed.length} edges → ${m.kg.edges.length} edges`);
        if (mod.removed.length === 0) throw new Error('strategy matches no knowledge-graph edges');
        const r = await this.trainPredictEvaluate(mod.kg, base);
        const id = this.nextId();
        const v: Version = {
          summary: this.summarize(id, fromId, mod.kg, r.model, r.performance, strategy, note, mod.removed.length),
          kg: mod.kg, model: r.model, predictions: r.predictions, paths: r.paths, embedding: projectGenes(r.model, this.inputs.sl.genes),
        };
        this.saveVersion(v);
        job.resultVersion = id;
      } catch (e) {
        job.error = (e as Error).message;
      } finally {
        job.running = false;
      }
    })();
  }

  versionData(id: number): VersionData {
    const v = this.version(id);
    return { summary: v.summary, predictions: v.predictions, embedding: v.embedding };
  }

  pathsFor(id: number, a: string, b: string): InterpretivePath[] {
    const v = this.version(id);
    const k = pairKey(a, b);
    const stored = v.paths[k] ?? new PathExplainer(v.kg, v.model).explain(k.split('|')[0], k.split('|')[1]);
    return stored.map((p) => orient(p, a));
  }

  metapathStats(id: number): MetapathStat[] {
    const v = this.version(id);
    const m = new Map<string, { paths: number; pairs: Set<string>; score: number; edges: Set<string> }>();
    for (const [k, ps] of Object.entries(v.paths))
      for (const p of ps) {
        const s = m.get(p.metapath) ?? { paths: 0, pairs: new Set(), score: 0, edges: new Set() };
        s.paths++;
        s.pairs.add(k);
        s.score += p.score;
        p.edgeIds.forEach((e) => s.edges.add(e));
        m.set(p.metapath, s);
      }
    return [...m.entries()]
      .map(([metapath, s]) => ({ metapath, pathCount: s.paths, pairCount: s.pairs.size, meanScore: s.score / s.paths, kgInstances: s.edges.size }))
      .sort((a, b) => b.pathCount - a.pathCount);
  }

  /** tool_2 translate: suspect_path_1 (+ knowledge_graph) -> metapath_summary_1 */
  metapathSummary(id: number, suspect: InterpretivePath): MetapathSummary {
    const v = this.version(id);
    const stats = this.metapathStats(id);
    const all = Object.values(v.paths).flat();
    const degree = new Map<string, number>();
    for (const e of v.kg.edges) {
      degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
      degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
    }
    const nodeById = new Map(v.kg.nodes.map((n) => [n.id, n]));
    return {
      suspect,
      metapath: stats.find((s) => s.metapath === suspect.metapath) ?? { metapath: suspect.metapath, pathCount: 1, pairCount: 1, meanScore: suspect.score, kgInstances: suspect.edgeIds.length },
      top: stats.slice(0, 12),
      relationCounts: Array.from(new Set(suspect.relations)).map((r) => ({ relation: r, edges: v.kg.edges.filter((e) => e.relation === r).length })),
      intermediates: suspect.nodes.slice(1, -1).map((nid) => ({
        id: nid, name: nodeById.get(nid)!.name, type: nodeById.get(nid)!.type, degree: degree.get(nid) ?? 0,
        pathCount: all.filter((p) => p.nodes.slice(1, -1).includes(nid)).length,
      })),
    };
  }

  metapathExamples(id: number, metapath: string, limit = 12): InterpretivePath[] {
    const v = this.version(id);
    return Object.values(v.paths).flat().filter((p) => p.metapath === metapath).sort((a, b) => b.score - a.score).slice(0, limit);
  }

  previewStrategy(id: number, strategy: MetapathStrategy) {
    const v = this.version(id);
    const ids = edgesToRemove(v.kg, strategy, Object.values(v.paths).flat());
    const affectedPairs = Object.entries(v.paths).filter(([, ps]) => ps.some((p) => p.edgeIds.some((e) => ids.has(e)))).length;
    return { count: ids.size, sample: [...ids].slice(0, 12), affectedPairs };
  }

  jobStatus() {
    return this.job;
  }
}
