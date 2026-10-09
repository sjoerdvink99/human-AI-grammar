// P4 [tool extract] r19 -> r20, [tool match] r20 -> r21 + r22, [tool translate] r22 -> r23.
import type { Point, StatementMatch, StatementRow, StmtGraph, Variant } from './types.ts';
import { entryBody, normalizeStatement } from './js.ts';

export const START = '⟨start⟩';
export const END = '⟨end⟩';

export function extractStatements(programs: Variant[]): StatementRow[] {
  const rows: StatementRow[] = [];
  for (const p of programs) {
    const body = entryBody(p.code);
    if (!body) continue;
    body.stmts.forEach((s, index) => rows.push({ programId: p.id, index, text: s.text, key: normalizeStatement(s.text) }));
  }
  return rows;
}

export function matchStatements(rows: StatementRow[]): { matches: StatementMatch[]; graph: StmtGraph } {
  const byKey = new Map<string, StatementMatch & { sumIdx: number }>();
  for (const r of rows) {
    const m = byKey.get(r.key) ?? { key: r.key, text: r.text, programs: [], meanIndex: 0, sumIdx: 0 };
    if (!m.programs.includes(r.programId)) m.programs.push(r.programId);
    m.sumIdx += r.index;
    byKey.set(r.key, m);
  }
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.key, (counts.get(r.key) ?? 0) + 1);
  const matches = [...byKey.values()].map(({ sumIdx, ...m }) => ({ ...m, meanIndex: sumIdx / counts.get(m.key)! }));

  const byProgram = new Map<string, StatementRow[]>();
  for (const r of rows) byProgram.set(r.programId, [...(byProgram.get(r.programId) ?? []), r]);
  const edges = new Map<string, { from: string; to: string; weight: number }>();
  for (const list of byProgram.values()) {
    const seq = [START, ...list.sort((a, b) => a.index - b.index).map((r) => r.key), END];
    for (let i = 0; i + 1 < seq.length; i++) {
      const id = seq[i] + '\u0000' + seq[i + 1];
      const e = edges.get(id) ?? { from: seq[i], to: seq[i + 1], weight: 0 };
      e.weight++;
      edges.set(id, e);
    }
  }
  const n = byProgram.size;
  const nodes = [
    { key: START, text: START, count: n },
    ...matches.map((m) => ({ key: m.key, text: m.text, count: m.programs.length })),
    { key: END, text: END, count: n },
  ];
  return { matches, graph: { nodes, edges: [...edges.values()] } };
}

/** Columns by mean statement position; rows within a column by frequency. */
export function layoutGraph(graph: StmtGraph, matches: StatementMatch[]): Point[] {
  const meanIdx = new Map(matches.map((m) => [m.key, m.meanIndex]));
  const maxIdx = Math.max(0, ...matches.map((m) => m.meanIndex));
  const col = (key: string) => (key === START ? -1 : key === END ? Math.round(maxIdx) + 1 : Math.round(meanIdx.get(key) ?? 0));
  const columns = new Map<number, typeof graph.nodes>();
  for (const node of graph.nodes) columns.set(col(node.key), [...(columns.get(col(node.key)) ?? []), node]);
  const pts: Point[] = [];
  for (const [c, list] of columns) {
    list.sort((a, b) => b.count - a.count);
    list.forEach((node, r) => pts.push({ id: node.key, x: c + 1, y: r }));
  }
  return pts;
}
