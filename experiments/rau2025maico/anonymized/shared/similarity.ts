// P2 [tool match] r3_2 + r4 -> r5: pairwise token-shingle similarity between variants and to the seed.
import type { MatchTable, Variant } from './types.ts';
import { tokenize } from './js.ts';

function shingles(code: string, n = 3): Set<string> {
  const t = tokenize(code);
  const s = new Set<string>();
  for (let i = 0; i + n <= t.length; i++) s.add(t.slice(i, i + n).join('\u0001'));
  if (t.length < n) s.add(t.join('\u0001'));
  return s;
}

export function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

export function matchVariants(variants: Variant[], seedCode: string): MatchTable {
  const sh = variants.map((v) => shingles(v.code));
  const seed = shingles(seedCode);
  const rows: MatchTable['rows'] = [];
  for (let i = 0; i < variants.length; i++) {
    for (let j = i + 1; j < variants.length; j++) {
      rows.push({ a: variants[i].id, b: variants[j].id, sim: jaccard(sh[i], sh[j]) });
    }
  }
  const simToSeed: Record<string, number> = {};
  variants.forEach((v, i) => (simToSeed[v.id] = jaccard(sh[i], seed)));
  return { rows, simToSeed };
}

/** Look-up helper: similarity matrix in the order of `ids`. */
export function simMatrix(ids: string[], table: MatchTable): number[][] {
  const idx = new Map(ids.map((id, i) => [id, i]));
  const m: number[][] = ids.map((_, i) => ids.map((__, j) => (i === j ? 1 : 0)));
  for (const r of table.rows) {
    const i = idx.get(r.a);
    const j = idx.get(r.b);
    if (i === undefined || j === undefined) continue;
    m[i][j] = m[j][i] = r.sim;
  }
  return m;
}
