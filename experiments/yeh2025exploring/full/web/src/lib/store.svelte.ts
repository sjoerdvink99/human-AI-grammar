// Client application state, named after the design's representations.
import { api, type SentenceDTO, type ConceptStatus } from './api';

export type Method = 'concepts' | 'interpolation' | 'llm';
export type SentenceType = 'statement' | 'question' | 'exclamation';

export interface Generated {
  id: string;
  runId: string;
  method: Method;
  text: string;
  originalText: string;
  sourceId: number;
  sourceText: string;
  params: string;
  createdAt: number;
  x: number | null;
  y: number | null;
  deleted: boolean;
  edited: boolean;
}

export interface Run { id: string; method: Method; sourceId: number; sourceText: string; params: string; createdAt: number }

export interface Filter {
  categories: string[] | null; // null = all
  minWords: number;
  maxWords: number;
  types: SentenceType[];
  search: string;
}

export function sentenceType(text: string): SentenceType {
  const t = text.trim();
  if (t.endsWith('?')) return 'question';
  if (t.endsWith('!')) return 'exclamation';
  return 'statement';
}
export const wordCount = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

export const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#86bcb6', '#a0cbe8', '#8cd17d'];
export const METHOD_COLORS: Record<Method, string> = { concepts: '#7b2cbf', interpolation: '#d1495b', llm: '#00798c' };
export const METHOD_NAMES: Record<Method, string> = { concepts: 'Concepts', interpolation: 'Interpolation', llm: 'LLM' };

class AppStore {
  datasetName = $state('');
  dataset = $state<SentenceDTO[]>([]);            // dataset_1 (+ positions_1 as x/y)
  hasCategories = $state(false);
  categorizing = $state(false);                    // process 2 running
  embeddingBackend = $state('');
  conceptStatus = $state<ConceptStatus>({ phase: 'idle', progress: 0, info: '' });
  loading = $state(false);
  error = $state('');

  selectedId = $state<number | null>(null);      // sentence_1 (embedding_1 lives on the server by id)
  hoveredGeneratedId = $state<string | null>(null);
  filter = $state<Filter>({ categories: null, minWords: 0, maxWords: 999, types: ['statement', 'question', 'exclamation'], search: '' }); // filter_1

  activeMethod = $state<Method>('concepts');
  drawMode = $state(false);
  interpolationTarget = $state<{ x: number; y: number } | null>(null); // interpolation_target_1

  generated = $state<Generated[]>([]);
  runs = $state<Run[]>([]);
  latestRunId = $state<Record<Method, string | null>>({ concepts: null, interpolation: null, llm: null });

  selected = $derived(this.dataset.find((s) => s.id === this.selectedId) ?? null);
  categories = $derived([...new Set(this.dataset.map((s) => s.category ?? 'Uncategorized'))].sort());
  categoryColor = $derived(new Map(this.categories.map((c, i) => [c, PALETTE[i % PALETTE.length]])));
  maxWordsInData = $derived(Math.max(1, ...this.dataset.map((s) => wordCount(s.text))));

  /** filtered_sentences_1 (tool_2 select) */
  filtered = $derived.by(() => {
    const f = this.filter;
    const q = f.search.trim().toLowerCase();
    return this.dataset.filter((s) => {
      const wc = wordCount(s.text);
      return (
        (f.categories === null || f.categories.includes(s.category ?? 'Uncategorized')) &&
        wc >= f.minWords && wc <= f.maxWords &&
        f.types.includes(sentenceType(s.text)) &&
        (!q || s.text.toLowerCase().includes(q))
      );
    });
  });
  filteredIds = $derived(new Set(this.filtered.map((s) => s.id)));

  /** curated_*_sentences_1 */
  curated = $derived(this.generated.filter((g) => !g.deleted));

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  applyState(s: Awaited<ReturnType<typeof api.state>>) {
    this.datasetName = s.name;
    this.dataset = s.sentences;
    this.hasCategories = s.hasCategories;
    this.categorizing = s.categorizing;
    this.embeddingBackend = s.embeddingBackend;
    this.conceptStatus = s.conceptStatus;
    this.filter = { categories: null, minWords: 0, maxWords: 999, types: ['statement', 'question', 'exclamation'], search: '' };
    this.selectedId = null;
    this.interpolationTarget = null;
    this.restoreHistory();
    this.startPolling();
  }

  async init() {
    try {
      const s = await api.state();
      if (s.sentences.length) this.applyState(s);
    } catch (e) { this.error = String(e); }
  }

  async load(fn: () => ReturnType<typeof api.state>) {
    this.loading = true; this.error = '';
    try { this.applyState(await fn()); } catch (e) { this.error = (e as Error).message; } finally { this.loading = false; }
  }

  /** Poll background processes 2 (categories) and 4 (concepts). */
  startPolling() {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(async () => {
      try {
        const st = await api.status();
        const wasCategorizing = this.categorizing;
        this.categorizing = st.categorizing;
        this.conceptStatus = st.conceptStatus;
        if (wasCategorizing && !st.categorizing) {
          const s = await api.state();
          const byId = new Map(s.sentences.map((x) => [x.id, x]));
          this.dataset = this.dataset.map((d) => ({ ...d, category: byId.get(d.id)?.category ?? d.category, clusterId: byId.get(d.id)?.clusterId ?? null }));
        }
        if (!st.categorizing && (st.conceptStatus.phase === 'ready' || st.conceptStatus.phase === 'error')) {
          clearInterval(this.pollTimer!); this.pollTimer = null;
        }
      } catch { /* server restarting */ }
    }, 1500);
  }

  select(id: number | null) {
    this.selectedId = id;
    this.interpolationTarget = null;
  }

  // ---------- processes 8–10 ----------
  /** Add a run of generated sentences, then embed + project them (model_1, tool_1) and compose onto the plot (tool_2). */
  async addRun(method: Method, sourceId: number, params: string, texts: string[]) {
    const source = this.dataset.find((d) => d.id === sourceId)!;
    const runId = `${method}-${Date.now().toString(36)}`;
    const run: Run = { id: runId, method, sourceId, sourceText: source.text, params, createdAt: Date.now() };
    const items: Generated[] = texts.map((text, i) => ({
      id: `${runId}-${i}`, runId, method, text, originalText: text, sourceId, sourceText: source.text, params,
      createdAt: run.createdAt, x: null, y: null, deleted: false, edited: false,
    }));
    this.runs = [run, ...this.runs];
    this.generated = [...items, ...this.generated];
    this.latestRunId = { ...this.latestRunId, [method]: runId };
    this.persist();
    await this.reproject(items.map((i) => i.id));
  }

  async reproject(ids: string[]) {
    const items = this.generated.filter((g) => ids.includes(g.id));
    if (!items.length) return;
    try {
      const { positions } = await api.project(items.map((g) => ({ id: g.id, text: g.text })));
      const pos = new Map(positions.map((p) => [p.id, p]));
      this.generated = this.generated.map((g) => (pos.has(g.id) ? { ...g, x: pos.get(g.id)!.x, y: pos.get(g.id)!.y } : g));
      this.persist();
    } catch (e) { this.error = `Projection failed: ${(e as Error).message}`; }
  }

  /** human modify: edit text (re-embedded and re-projected) */
  async editGenerated(id: string, text: string) {
    const t = text.trim();
    if (!t) return;
    this.generated = this.generated.map((g) => (g.id === id ? { ...g, text: t, edited: t !== g.originalText } : g));
    this.persist();
    await this.reproject([id]);
  }

  /** human modify: delete / restore */
  setDeleted(id: string, deleted: boolean) {
    this.generated = this.generated.map((g) => (g.id === id ? { ...g, deleted } : g));
    this.persist();
  }

  private key() { return `systemx:history:${this.datasetName}`; }
  persist() {
    try { localStorage.setItem(this.key(), JSON.stringify({ runs: this.runs, generated: this.generated })); } catch { /* quota */ }
  }
  restoreHistory() {
    try {
      const raw = localStorage.getItem(this.key());
      const data = raw ? JSON.parse(raw) : { runs: [], generated: [] };
      // only keep items whose source sentence still exists in this dataset
      const ok = (r: { sourceId: number; sourceText: string }) => this.dataset.some((d) => d.id === r.sourceId && d.text === r.sourceText);
      this.runs = (data.runs as Run[]).filter(ok);
      this.generated = (data.generated as Generated[]).filter(ok);
      this.latestRunId = { concepts: null, interpolation: null, llm: null };
      for (const r of [...this.runs].reverse()) this.latestRunId[r.method] = r.id;
      const missing = this.generated.map((g) => g.id);
      if (missing.length) void this.reproject(missing); // projection model is refit on each load
    } catch { this.runs = []; this.generated = []; }
  }
}

export const app = new AppStore();
