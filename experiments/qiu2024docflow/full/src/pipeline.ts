// tool_1 pipeline execution: computes the document set flowing out of each component.
import type { Edge } from '@xyflow/react';
import type { Corpus, DocRow } from '../shared/types';
import type {
  CategorizerResult, CategorizerSettings, DocSet, ExplorerResult, ExplorerSettings, MapperResult, MapperSettings, PNode,
} from './types';

export interface Graph {
  nodes: PNode[];
  edges: Edge[];
  corpus: Corpus | null;
}

export const inputNodeId = (g: Graph, id: string) => g.edges.find((e) => e.target === id)?.source;

export function inputOf(g: Graph, id: string, seen = new Set<string>()): DocSet | null {
  const src = inputNodeId(g, id);
  return src ? outputOf(g, src, seen) : null;
}

/** Point-in-polygon (ray casting) for lasso selection. */
export function inPolygon([x, y]: [number, number], poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** [tool_1 select] retrieved_documents_2: candidates at or above the retrieval_threshold. */
export function applyThreshold(scores: { id: string; score: number }[], s: ExplorerSettings) {
  return scores.filter((x) => x.score >= s.threshold).slice(0, s.maxResults);
}

/** [tool_1 select] category_documents: documents in the chosen categories (all if none chosen). */
export function categoryDocuments(r: CategorizerResult, chosen: number[], inputIds: Set<string>) {
  return Object.entries(r.memberships)
    .filter(([id, c]) => inputIds.has(id) && (chosen.length === 0 || chosen.includes(c)))
    .map(([id]) => id);
}

export function outputOf(g: Graph, id: string, seen = new Set<string>()): DocSet | null {
  if (seen.has(id)) return null; // cycle guard
  seen.add(id);
  const node = g.nodes.find((n) => n.id === id);
  if (!node) return null;
  const d = node.data;
  if (node.type === 'corpus') return g.corpus ? { embeddingId: null, ids: g.corpus.rows.map((r) => r.__id) } : null;
  const input = inputOf(g, id, seen);
  if (!input) return null;
  const inSet = new Set(input.ids);
  switch (node.type) {
    case 'encoder':
      return d.embeddingId ? { embeddingId: d.embeddingId, ids: input.ids } : null;
    case 'explorer': {
      const r = d.result as ExplorerResult | undefined;
      if (!r) return input; // no query yet: pass through, shown as a table
      if (r.mode === 'keyword') return { embeddingId: input.embeddingId, ids: r.matched!.filter((x) => inSet.has(x)) };
      const kept = applyThreshold(r.scores!.filter((x) => inSet.has(x.id)), d.settings as ExplorerSettings);
      return { embeddingId: input.embeddingId, ids: kept.map((x) => x.id), scores: Object.fromEntries(kept.map((x) => [x.id, x.score])) };
    }
    case 'categorizer': {
      const r = d.result as CategorizerResult | undefined;
      if (!r) return null;
      return { embeddingId: input.embeddingId, ids: categoryDocuments(r, (d.settings as CategorizerSettings).chosen, inSet) };
    }
    case 'mapper': {
      const r = d.result as MapperResult | undefined;
      const lasso = (d.settings as MapperSettings).lasso;
      if (!r || !lasso) return input;
      return { embeddingId: input.embeddingId, ids: input.ids.filter((x) => r.layout[x] && inPolygon(r.layout[x], lasso)) };
    }
    default:
      return null;
  }
}

/** True when the input contains documents the component has not processed yet. */
export function isStale(input: DocSet | null, candidateIds: string[] | undefined) {
  if (!input || !candidateIds) return false;
  const c = new Set(candidateIds);
  return input.ids.some((x) => !c.has(x));
}

/** [tool_1 match] lexical search: documents whose text contains the query text. */
export function lexicalMatch(rows: DocRow[], ids: string[], keyword: string, fields: string[]): string[] {
  const k = keyword.trim().toLowerCase();
  if (!k) return ids;
  const byId = new Map(rows.map((r) => [r.__id, r]));
  return ids.filter((id) => {
    const r = byId.get(id);
    return !!r && fields.some((f) => (r[f] ?? '').toLowerCase().includes(k));
  });
}

export const isQuestion = (q: string) => q.trim().endsWith('?');

/** Topological order of components (for "Run all" after restoring a pipeline). */
export function topoOrder(g: Graph): string[] {
  const indeg = new Map(g.nodes.map((n) => [n.id, 0]));
  g.edges.forEach((e) => indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1));
  const q = g.nodes.filter((n) => !indeg.get(n.id)).map((n) => n.id);
  const out: string[] = [];
  while (q.length) {
    const id = q.shift()!;
    out.push(id);
    g.edges.filter((e) => e.source === id).forEach((e) => {
      indeg.set(e.target, indeg.get(e.target)! - 1);
      if (!indeg.get(e.target)) q.push(e.target);
    });
  }
  return out;
}

export function titleField(c: Corpus | null): string {
  if (!c) return '';
  return c.columns.find((x) => /title/i.test(x)) ?? c.columns.find((x) => x !== c.idColumn) ?? c.columns[0];
}

/** Text fields of the encoder upstream of a node (for lexical search and display). */
export function upstreamTextFields(g: Graph, id: string): string[] {
  let cur: string | undefined = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const n = g.nodes.find((x) => x.id === cur);
    if (n?.type === 'encoder') return n.data.settings.textFields;
    cur = inputNodeId(g, cur);
  }
  return g.corpus?.columns ?? [];
}

export function toCSV(rows: Record<string, string>[], columns: string[]): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return [columns.map(esc).join(','), ...rows.map((r) => columns.map((c) => esc(String(r[c] ?? ''))).join(','))].join('\n');
}

export function download(name: string, content: string, type = 'text/plain') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}
