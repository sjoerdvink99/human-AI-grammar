// Application state and process orchestration. Names follow the design's identifiers.

import type {
  AppStateSummary, GeneFeature, InterpretivePath, KnowledgeGraph, MetapathStrategy, ModelVersion, PipelineStep, Round,
} from "../shared/types.ts";
import { GENES, loadRawInputs, type RawInputs } from "./data/dataset.ts";
import { composeGeneFeatures, composeKnowledgeGraph, splitPairs, type Split } from "./pipeline/compose.ts";
import { extractSequenceFeatures } from "./pipeline/sequenceFeatures.ts";
import { DESCRIPTION_DIMENSIONS, translateDescriptions } from "./model/descriptionFeatures.ts";
import { predict, trainPredictor } from "./model/predictor.ts";
import { evaluatePredictions } from "./pipeline/evaluate.ts";
import { applyStrategy, validateStrategy } from "./pipeline/modify.ts";
import { providerName } from "./model/provider.ts";

const PROCESS1_STEPS: [string, string][] = [
  ["compose_kg", "[tool_1 compose] sl_graph + protein_kg → knowledge_graph"],
  ["extract", "[tool_1 extract] gene_sequences → sequence_features"],
  ["translate", "[model_1 translate] gene_descriptions → description_features"],
  ["compose_features", "[tool_1 compose] → gene_features"],
  ["train", "[model_2 train] → trained_model"],
  ["predict", "[model_2 predict] → predictions + interpretive_paths"],
  ["evaluate", "[tool_1 evaluate] → performance"],
];

class AppState {
  raw: RawInputs = loadRawInputs();
  split: Split = splitPairs(this.raw);
  pipeline: PipelineStep[] = PROCESS1_STEPS.map(([key, label]) => ({ key, label, status: "pending" }));
  running = false;
  geneFeatures: GeneFeature[] = [];
  knowledgeGraphs = new Map<number, KnowledgeGraph>();
  versions = new Map<number, ModelVersion>();
  currentVersion: number | null = null;
  rounds: Round[] = [];
  geneDiseases = new Map(GENES.map(([g, , , d]) => [g, d.map((x) => `dis:${x}`)]));

  summary(): AppStateSummary {
    const lastRound = this.rounds[this.rounds.length - 1];
    return {
      pipeline: this.pipeline,
      ready: this.currentVersion !== null,
      currentVersion: this.currentVersion,
      latestModifiedVersion: lastRound ? lastRound.to : null,
      versions: [...this.versions.values()].map((v) => ({
        version: v.version, kgVersion: v.kgVersion, performance: v.performance, strategy: v.strategy, operationNote: v.operationNote,
      })),
      rounds: this.rounds,
      modelProvider: providerName(),
      descriptionDimensions: DESCRIPTION_DIMENSIONS,
    };
  }

  private async step<T>(key: string, fn: () => Promise<T> | T, detail?: (r: T) => string): Promise<T> {
    const s = this.pipeline.find((p) => p.key === key)!;
    s.status = "running";
    s.detail = undefined;
    try {
      const r = await fn();
      s.status = "done";
      s.detail = detail?.(r);
      return r;
    } catch (e) {
      s.status = "error";
      s.detail = (e as Error).message;
      throw e;
    }
  }

  /** Process 1: build the KG and gene features, train, predict, evaluate. */
  async runProcess1() {
    if (this.running) return;
    this.running = true;
    this.pipeline.forEach((p) => ((p.status = "pending"), (p.detail = undefined)));
    try {
      const kg = await this.step("compose_kg", () => composeKnowledgeGraph(this.raw, this.split), (k) => `${k.nodes.length} nodes, ${k.edges.length} edges`);
      const seq = await this.step("extract", () =>
        Object.fromEntries(this.raw.geneSequences.map((g) => [g.gene, extractSequenceFeatures(g.sequence)])), (r) => `${Object.keys(r).length} genes × 23 features`);
      const translateStep = this.pipeline.find((p) => p.key === "translate")!;
      const desc = await this.step("translate", () =>
        translateDescriptions(this.raw.geneDescriptions, (msg) => (translateStep.detail = msg)), (r) => `${Object.keys(r).length} genes × ${DESCRIPTION_DIMENSIONS.length} dimensions via ${providerName()}`);
      this.geneFeatures = await this.step("compose_features", () => composeGeneFeatures(seq, desc), (r) => `${r.length} gene vectors of length ${r[0]?.vector.length}`);
      this.knowledgeGraphs = new Map([[1, kg]]);
      this.versions.clear();
      this.rounds = [];
      const v = await this.trainPredictEvaluate(kg, 1, true);
      this.versions.set(1, v);
      this.currentVersion = 1;
    } finally {
      this.running = false;
    }
  }

  private async trainPredictEvaluate(kg: KnowledgeGraph, version: number, trackSteps: boolean): Promise<ModelVersion> {
    const run = <T>(key: string, fn: () => T, detail?: (r: T) => string) => (trackSteps ? this.step(key, fn, detail) : Promise.resolve(fn()));
    const { model, index } = await run("train", () => trainPredictor(kg, this.geneFeatures, this.split, version), (r) => `${r.model.metapaths.length} metapath weights`);
    const out = await run("predict", () => predict(model, index, this.geneFeatures, this.split, this.geneDiseases), (r) => `${r.predictions.length} scored pairs, ${r.interpretivePaths.length} paths`);
    const performance = await run("evaluate", () => evaluatePredictions(out.predictions, this.split), (r) => r.map((x) => `${x.metric} ${x.value.toFixed(2)}`).join(" · "));
    return {
      version, kgVersion: kg.version, trainedModel: model, predictions: out.predictions, interpretivePaths: out.interpretivePaths, performance,
      kgStats: { nodes: kg.nodes.length, edges: kg.edges.length },
    };
  }

  version(v: number): ModelVersion {
    const mv = this.versions.get(v);
    if (!mv) throw new Error(`No model version ${v}`);
    return mv;
  }

  findPath(v: number, pathId: string): InterpretivePath | undefined {
    return this.version(v).interpretivePaths.find((p) => p.id === pathId);
  }

  /** Process 3: tool_1 modify → model_2 train → model_2 predict → tool_1 evaluate. */
  async refine(strategy: MetapathStrategy, operationNote: string): Promise<Round> {
    if (this.currentVersion === null) throw new Error("Process 1 has not finished");
    const pending = this.rounds.find((r) => !r.decision);
    if (pending) throw new Error(`Round ${pending.id} awaits a decision (adopt or keep previous)`);
    const base = this.version(this.currentVersion);
    const err = validateStrategy(strategy, base.trainedModel.metapaths);
    if (err) throw new Error(`Invalid metapath_strategy: ${err}`);
    if (!operationNote?.trim()) throw new Error("operation_note is required");
    const newVersion = Math.max(...this.versions.keys()) + 1;
    const path = strategy.pathId ? this.findPath(base.version, strategy.pathId) : undefined;
    const kg2 = applyStrategy(this.knowledgeGraphs.get(base.kgVersion)!, strategy, newVersion, path);
    this.knowledgeGraphs.set(newVersion, kg2);
    const mv = await this.trainPredictEvaluate(kg2, newVersion, false);
    mv.strategy = strategy;
    mv.operationNote = operationNote.trim();
    mv.parentVersion = base.version;
    this.versions.set(newVersion, mv);
    const round: Round = { id: this.rounds.length + 1, from: base.version, to: newVersion, strategy, operationNote: mv.operationNote };
    this.rounds.push(round);
    return round;
  }

  /** Process 3, last step: [human select] closes the loop back to the modifier state. */
  decide(roundId: number, decision: "adopted" | "reverted"): Round {
    const r = this.rounds.find((x) => x.id === roundId);
    if (!r) throw new Error("No such round");
    r.decision = decision;
    this.currentVersion = decision === "adopted" ? r.to : r.from;
    return r;
  }
}

export const state = new AppState();
