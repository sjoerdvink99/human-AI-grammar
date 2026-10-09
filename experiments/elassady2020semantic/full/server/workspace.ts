// The workspace: application state named after the design's representations, and the six processes.
import fs from 'node:fs';
import path from 'node:path';
import type {
  ConceptNode,
  ConceptVector,
  Doc,
  DocumentDetail,
  EditRequest,
  GuideStep,
  Keyword,
  ModelInfo,
  Recommendation,
  Topic,
  TopicDocument,
  WeightedKeyword,
  WordPositions,
  WorkspaceView,
} from '../shared/types.ts';
import { extractSeedConcepts, fallbackSeeds } from './model/seedConcepts.ts';
import { fallbackTopics, trainTopicModel } from './model/topicModel.ts';
import { applyEdit, buildHierarchy, recolor, rootOf, wordOwner } from './tools/concepts.ts';
import { buildEmbeddings, type Embeddings } from './tools/embeddings.ts';
import { expandConcepts } from './tools/expand.ts';
import { projectWords } from './tools/projection.ts';
import { evaluateQuality, nextRecommendation, recommend } from './tools/recommender.ts';
import { descriptorScores, documentKeywords, extractKeywords, indexDocuments, type TextIndex } from './tools/text.ts';
import { topicDocuments } from './tools/topics.ts';
import { weightKeywords } from './tools/weights.ts';

const SAVE_FILE = path.resolve('data/workspace.json');
const CANVAS_WORDS = 320;

export interface Progress {
  busy: boolean;
  stage: string;
  error: string | null;
}

interface Persisted {
  corpusName: string;
  documents: Doc[];
  corpusKeywords: Keyword[];
  conceptVectors: ConceptVector[];
  descriptorScores: Record<string, number>;
  canvasWords: string[];
  wordPositions: WordPositions;
  projectionVersion: number;
  conceptHierarchy: ConceptNode[];
  weightedKeywords: WeightedKeyword[];
  topicHierarchy: Topic[];
  topicVersion: number;
  conceptsEditedSinceProjection: boolean;
  conceptsEditedSinceTopics: boolean;
  modelLog: ModelInfo[];
}

export class Workspace {
  progress: Progress = { busy: false, stage: '', error: null };
  // documents_1 and derived text index
  documents: Doc[] = [];
  corpusName = '';
  index: TextIndex | null = null;
  // word_embeddings_1
  embeddings: Embeddings = new Map();
  embeddingSource = '';
  corpusKeywords: Keyword[] = [];
  conceptVectors: ConceptVector[] = [];
  descriptorScores: Record<string, number> = {};
  canvasWords: string[] = [];
  wordPositions: WordPositions = {};
  projectionVersion = 0;
  conceptHierarchy: ConceptNode[] = [];
  weightedKeywords: WeightedKeyword[] = [];
  topicHierarchy: Topic[] = [];
  topicVersion = 0;
  conceptsEditedSinceProjection = false;
  conceptsEditedSinceTopics = false;
  modelLog: ModelInfo[] = [];
  // process 4: recommendations skipped during the current tour
  skipped = new Set<string>();

  get ready() {
    return this.conceptHierarchy.length > 0 && this.topicHierarchy.length > 0;
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.progress.busy) throw new Error('Another computation is running.');
    this.progress = { busy: true, stage: 'starting', error: null };
    try {
      const out = await fn();
      this.progress = { busy: false, stage: '', error: null };
      return out;
    } catch (e) {
      this.progress = { busy: false, stage: '', error: (e as Error).message };
      throw e;
    }
  }

  private stage(s: string) {
    this.progress.stage = s;
    console.log(`[workspace] ${s}`);
  }

  private log(step: string, source: ModelInfo['source'], error?: string) {
    this.modelLog.unshift({ step, source, error, at: new Date().toISOString() });
    this.modelLog = this.modelLog.slice(0, 30);
  }

  private loadCorpus(name: string, docs: Doc[]) {
    this.corpusName = name;
    this.documents = docs;
    this.index = indexDocuments(docs);
    const e = buildEmbeddings(this.index);
    this.embeddings = e.embeddings;
    this.embeddingSource = e.source;
  }

  // ---------------- Process 1: initialise ----------------

  /** Process 1, first half: tool_1 extract → model_1 extract → tool_2 expand. Returns concept_vectors_1 for human review. */
  initExtract(name: string, docs: Doc[], k: number): Promise<{ conceptVectors: ConceptVector[]; vocabulary: string[]; embeddingSource: string }> {
    return this.run(async () => {
      this.stage('preparing corpus and word embeddings');
      this.loadCorpus(name, docs);
      this.stage('tool_1 extract: corpus keywords');
      this.corpusKeywords = extractKeywords(this.index!);
      this.stage('model_1 extract: seed concepts (calling the model)');
      let seeds;
      try {
        const r = await extractSeedConcepts(this.corpusKeywords, this.documents, k);
        seeds = r.seeds;
        this.log('model_1 extract', r.source);
      } catch (e) {
        seeds = fallbackSeeds(this.corpusKeywords, this.embeddings, k);
        this.log('model_1 extract', 'fallback', (e as Error).message);
      }
      this.stage('tool_2 expand: concept expansion');
      this.conceptVectors = expandConcepts(seeds, this.corpusKeywords, this.embeddings);
      // reset downstream state
      this.conceptHierarchy = [];
      this.topicHierarchy = [];
      this.save();
      return {
        conceptVectors: this.conceptVectors,
        vocabulary: this.corpusKeywords.map((x) => x.word),
        embeddingSource: this.embeddingSource,
      };
    });
  }

  /** Process 1, second half: (human modify done in UI) → tool_1 evaluate → tool_3 translate → tool_4 assign → tool_4 modify → model_2 train. */
  initBuild(edited: ConceptVector[]): Promise<WorkspaceView> {
    return this.run(async () => {
      if (!this.index) throw new Error('Extract concepts first.');
      const vocab = new Set(this.index.df.keys());
      // concept_vectors_2: the human-modified concepts (words must exist in the corpus, unique across concepts)
      const seen = new Set<string>();
      this.conceptVectors = edited
        .map((c) => ({
          name: c.name.trim() || 'concept',
          seeds: c.seeds.filter((w) => vocab.has(w)),
          words: c.words.filter((w) => vocab.has(w.word) && !seen.has(w.word) && (seen.add(w.word), true)),
        }))
        .filter((c) => c.words.length);
      if (!this.conceptVectors.length) throw new Error('Keep at least one concept with words.');
      const conceptWords = this.conceptVectors.flatMap((c) => c.words.map((w) => w.word));
      const extra = this.corpusKeywords.map((k) => k.word).filter((w) => !seen.has(w));
      this.canvasWords = [...conceptWords, ...extra.slice(0, Math.max(60, CANVAS_WORDS - conceptWords.length))];

      this.stage('tool_1 evaluate: descriptor scores');
      this.descriptorScores = descriptorScores(this.index, this.canvasWords);

      this.stage('tool_3 translate: word projection');
      const flat: ConceptNode[] = recolor(
        this.conceptVectors.map((c, i) => ({ id: `c${i + 1}`, name: c.name, parentId: null, words: c.words.map((w) => w.word), color: '' })),
      );
      this.wordPositions = projectWords(flat, this.canvasWords, this.embeddings);
      this.projectionVersion++;

      this.stage('tool_4 assign: concept hierarchy');
      this.conceptHierarchy = buildHierarchy(this.conceptVectors, this.embeddings, this.descriptorScores);

      this.stage('tool_4 modify: keyword weights');
      this.weightedKeywords = weightKeywords(this.conceptHierarchy, this.canvasWords, this.descriptorScores, this.embeddings);

      await this.train();
      this.conceptsEditedSinceProjection = false;
      this.conceptsEditedSinceTopics = false;
      this.skipped.clear();
      this.save();
      return this.view();
    });
  }

  private async train() {
    this.stage('model_2 train: hierarchical topic model (calling the model)');
    try {
      const r = await trainTopicModel(this.documents, this.weightedKeywords, this.conceptHierarchy, this.index!);
      this.topicHierarchy = r.topics;
      this.log('model_2 train', r.source);
    } catch (e) {
      this.topicHierarchy = fallbackTopics(this.documents, this.weightedKeywords, this.conceptHierarchy, this.index!);
      this.log('model_2 train', 'fallback', (e as Error).message);
    }
    this.topicVersion++;
  }

  // ---------------- Process 2: inspect topic associations ----------------

  /** tool_4 select */
  topicDocuments(topicId: string): TopicDocument[] {
    const ids = new Set(topicDocuments(this.topicHierarchy, topicId));
    return this.documents
      .filter((d) => ids.has(d.id))
      .map((d) => ({ id: d.id, title: d.title, snippet: d.text.slice(0, 140) }));
  }

  /** tool_4 extract */
  documentDetail(docId: string): DocumentDetail | null {
    const d = this.documents.find((x) => x.id === docId);
    if (!d || !this.index) return null;
    const owner = wordOwner(this.conceptHierarchy);
    return {
      id: d.id,
      title: d.title,
      text: d.text,
      keywords: documentKeywords(this.index, d.id, undefined, 10).map((k) => ({
        word: k.word,
        score: Math.round(k.score * 100) / 100,
        conceptId: owner.has(k.word) ? (rootOf(this.conceptHierarchy, owner.get(k.word)!.id)?.id ?? null) : null,
      })),
    };
  }

  // ---------------- Process 3: direct concept refinement ----------------

  /** tool_4 modify */
  edit(req: EditRequest): WorkspaceView {
    if (this.progress.busy) throw new Error('Wait for the running computation to finish.');
    const known = new Set(this.canvasWords);
    const words = req.words.filter((w) => known.has(w));
    this.conceptHierarchy = applyEdit(this.conceptHierarchy, { ...req, words }, this.descriptorScores);
    this.conceptsEditedSinceProjection = true;
    this.conceptsEditedSinceTopics = true;
    this.save();
    return this.view();
  }

  // ---------------- Process 4: guided concept refinement ----------------

  private recommendations(): { recs: Recommendation[]; quality: ReturnType<typeof evaluateQuality> } {
    const ctx = {
      nodes: this.conceptHierarchy,
      topics: this.topicHierarchy,
      emb: this.embeddings,
      scores: this.descriptorScores,
      index: this.index!,
    };
    const quality = evaluateQuality(ctx); // tool_5 evaluate
    return { recs: recommend(ctx, quality), quality }; // tool_5 assign
  }

  startTour() {
    this.skipped.clear();
    return this.guideNext();
  }

  /** tool_5 evaluate → tool_5 assign → tool_5 select */
  guideNext(): GuideStep {
    const { recs, quality } = this.recommendations();
    const next = nextRecommendation(recs, this.skipped, this.conceptHierarchy, this.wordPositions);
    const summary = quality.scores.filter((q) => q.kind !== 'word');
    return { ...next, qualitySummary: summary };
  }

  /** human select (accept/skip) → tool_4 modify on accept; then the tour continues with the next recommendation. */
  guideRespond(recId: string, decision: 'accept' | 'skip'): { view: WorkspaceView; next: GuideStep } {
    const { recs } = this.recommendations();
    const rec = recs.find((r) => r.id === recId);
    if (decision === 'accept') {
      if (!rec) throw new Error('This suggestion no longer applies; showing the next one.');
      this.edit(rec.edit);
    } else this.skipped.add(recId);
    return { view: this.view(), next: this.guideNext() };
  }

  // ---------------- Process 5: update word projection ----------------

  /** tool_3 translate → word_positions_2 (tool_4 translate is the client redraw) */
  updateProjection(): WorkspaceView {
    if (this.progress.busy) throw new Error('Wait for the running computation to finish.');
    this.wordPositions = projectWords(this.conceptHierarchy, this.canvasWords, this.embeddings);
    this.projectionVersion++;
    this.conceptsEditedSinceProjection = false;
    this.save();
    return this.view();
  }

  // ---------------- Process 6: update topic modeling ----------------

  /** tool_4 modify → weighted_keywords_2 → model_2 train → topic_hierarchy_2 */
  updateTopics(): Promise<WorkspaceView> {
    return this.run(async () => {
      this.stage('tool_4 modify: keyword weights from refined concepts');
      this.weightedKeywords = weightKeywords(this.conceptHierarchy, this.canvasWords, this.descriptorScores, this.embeddings);
      await this.train();
      this.conceptsEditedSinceTopics = false;
      this.save();
      return this.view();
    });
  }

  // ---------------- view & persistence ----------------

  view(): WorkspaceView {
    return {
      corpusName: this.corpusName,
      documentCount: this.documents.length,
      conceptHierarchy: this.conceptHierarchy,
      wordPositions: this.wordPositions,
      projectionVersion: this.projectionVersion,
      descriptorScores: this.descriptorScores,
      keywords: this.canvasWords,
      weightedKeywords: this.weightedKeywords,
      topicHierarchy: this.topicHierarchy,
      topicVersion: this.topicVersion,
      conceptsEditedSinceProjection: this.conceptsEditedSinceProjection,
      conceptsEditedSinceTopics: this.conceptsEditedSinceTopics,
      modelLog: this.modelLog,
    };
  }

  save() {
    const p: Persisted = {
      corpusName: this.corpusName,
      documents: this.documents,
      corpusKeywords: this.corpusKeywords,
      conceptVectors: this.conceptVectors,
      descriptorScores: this.descriptorScores,
      canvasWords: this.canvasWords,
      wordPositions: this.wordPositions,
      projectionVersion: this.projectionVersion,
      conceptHierarchy: this.conceptHierarchy,
      weightedKeywords: this.weightedKeywords,
      topicHierarchy: this.topicHierarchy,
      topicVersion: this.topicVersion,
      conceptsEditedSinceProjection: this.conceptsEditedSinceProjection,
      conceptsEditedSinceTopics: this.conceptsEditedSinceTopics,
      modelLog: this.modelLog,
    };
    fs.mkdirSync(path.dirname(SAVE_FILE), { recursive: true });
    fs.writeFileSync(SAVE_FILE, JSON.stringify(p));
  }

  load(): boolean {
    if (!fs.existsSync(SAVE_FILE)) return false;
    try {
      const p = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8')) as Persisted;
      if (!p.documents?.length) return false;
      this.loadCorpus(p.corpusName, p.documents); // embeddings are recomputed deterministically
      Object.assign(this, {
        corpusKeywords: p.corpusKeywords,
        conceptVectors: p.conceptVectors,
        descriptorScores: p.descriptorScores,
        canvasWords: p.canvasWords,
        wordPositions: p.wordPositions,
        projectionVersion: p.projectionVersion,
        conceptHierarchy: p.conceptHierarchy,
        weightedKeywords: p.weightedKeywords,
        topicHierarchy: p.topicHierarchy,
        topicVersion: p.topicVersion,
        conceptsEditedSinceProjection: p.conceptsEditedSinceProjection,
        conceptsEditedSinceTopics: p.conceptsEditedSinceTopics,
        modelLog: p.modelLog ?? [],
      });
      return true;
    } catch (e) {
      console.warn('could not load saved workspace', e);
      return false;
    }
  }
}
