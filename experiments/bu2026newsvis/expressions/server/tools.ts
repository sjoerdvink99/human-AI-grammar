import type { KnowledgeEntry, KnowledgeMatch, Table, TimeRange, Cell } from '../shared/types.ts';

const STOP = new Set('the a an and or of to in on for with by at from is are was were be been as that this it its into than then over under about after before up down more less has have had will would can could their they them his her our your not but also which who what when where while per'.split(' '));

export function tokenize(s: string): string[] {
  return s.toLowerCase().replace(/[^a-z0-9&%\s-]/g, ' ').split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t)).map(stem);
}
function stem(t: string) { return t.replace(/(ing|ed|es|s)$/, '') || t; }

/** tool_1 match: TF-IDF cosine similarity between each semantic chunk and each knowledge entry. */
export function matchKnowledge(chunks: string[], knowledge: KnowledgeEntry[], topK = 3, minScore = 0.05): KnowledgeMatch[] {
  const docs = knowledge.map((k) => tokenize(`${k.term} ${k.term} ${k.text}`));
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const N = docs.length;
  const vec = (tokens: string[]) => {
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);
    const v = new Map<string, number>();
    for (const [t, c] of tf) v.set(t, c * Math.log(1 + N / (1 + (df.get(t) ?? 0))));
    return v;
  };
  const cos = (a: Map<string, number>, b: Map<string, number>) => {
    let dot = 0, na = 0, nb = 0;
    for (const [t, x] of a) { na += x * x; const y = b.get(t); if (y) dot += x * y; }
    for (const y of b.values()) nb += y * y;
    return na && nb ? dot / Math.sqrt(na * nb) : 0;
  };
  const kv = docs.map(vec);
  return chunks.map((c, chunkIndex) => {
    const cv = vec(tokenize(c));
    const entries = knowledge
      .map((k, i) => ({ id: k.id, term: k.term, text: k.text, score: Math.round(cos(cv, kv[i]) * 1000) / 1000 }))
      .filter((e) => e.score >= minScore)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
    return { chunkIndex, entries };
  });
}

/** Selection returned by model_1 select (process 6), applied deterministically. */
export interface DataSelection { x: string; y: string[]; seriesColumn?: string | null; filters: { column: string; values: string[] }[]; dateColumn?: string | null }

function toMonth(v: Cell): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  const m = s.match(/^(\d{4})[-/.](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  const y = s.match(/^(\d{4})$/);
  if (y) return `${y[1]}-01`;
  const d = new Date(s);
  return isNaN(+d) ? null : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function applySelection(table: Table, sel: DataSelection, range: TimeRange): Table {
  const cols = new Set(table.columns);
  if (!cols.has(sel.x)) throw new Error(`Selected x column "${sel.x}" not in table`);
  const ys = sel.y.filter((c) => cols.has(c));
  if (!ys.length) throw new Error('No valid value columns selected');
  const dateCol = sel.dateColumn && cols.has(sel.dateColumn) ? sel.dateColumn : null;
  let rows = table.rows.filter((r) => sel.filters.every((f) => !cols.has(f.column) || !f.values.length || f.values.map(String).includes(String(r[f.column]))));
  if (dateCol) {
    rows = rows.filter((r) => {
      const m = toMonth(r[dateCol]);
      return !m || ((!range.start || m >= range.start) && (!range.end || m <= range.end));
    });
  }
  const seriesCol = sel.seriesColumn && cols.has(sel.seriesColumn) ? sel.seriesColumn : null;
  const out: Record<string, Cell>[] = [];
  for (const r of rows) {
    for (const y of ys) {
      const val = typeof r[y] === 'number' ? r[y] : Number(String(r[y]).replace(/[,%$]/g, ''));
      if (r[y] === null || r[y] === '' || Number.isNaN(val)) continue;
      out.push({ [sel.x]: r[sel.x], series: seriesCol ? String(r[seriesCol]) : y, value: val as number });
    }
  }
  return { columns: [sel.x, 'series', 'value'], rows: out, source: 'uploaded table (selection by model_1)' };
}
