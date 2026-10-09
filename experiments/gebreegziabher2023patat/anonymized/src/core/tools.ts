import { lfLabel, relabelLF } from './lf';
import { lfId } from './generate';
import type { Aggregation, Embedding, HumanLabel, LabelingFunction, Prediction, Row, RowTag, Schema, SortKey, Vote } from './types';

/** P10 tool_3 assign: r28 votes + r27 strategy → r29 aggregated labels. */
export function aggregateVotes(votes: Vote[], strategy: Aggregation, lfOrder: string[]): RowTag[] {
  const byRow = new Map<string, Vote[]>();
  for (const v of votes) {
    const l = byRow.get(v.rowId) ?? [];
    l.push(v);
    byRow.set(v.rowId, l);
  }
  const order = new Map(lfOrder.map((id, i) => [id, i]));
  const out: RowTag[] = [];
  for (const [rowId, vs] of byRow) {
    const counts = new Map<string, number>();
    for (const v of vs) counts.set(v.label, (counts.get(v.label) ?? 0) + 1);
    const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const note = ranked.map(([l, n]) => `${l}:${n}`).join(' ');
    if (strategy === 'unanimous') {
      if (ranked.length === 1) out.push({ rowId, label: ranked[0][0], note });
    } else if (strategy === 'majority') {
      if (ranked.length === 1 || ranked[0][1] > ranked[1][1]) out.push({ rowId, label: ranked[0][0], note });
      else out.push({ rowId, label: '(tie)', note });
    } else {
      const first = [...vs].sort((a, b) => (order.get(a.lfId) ?? 1e9) - (order.get(b.lfId) ?? 1e9))[0];
      out.push({ rowId, label: first.label, note: `by ${first.lfId}` });
    }
  }
  return out;
}

/** P8 tool_3 assign: r23 embeddings → r24 cluster labels (k-means++ with a fixed seed). */
export function kmeans(embs: Embedding[], k: number, seed = 7): { tags: RowTag[]; centroids: number[][] } {
  if (!embs.length) return { tags: [], centroids: [] };
  k = Math.max(1, Math.min(k, embs.length));
  let s = seed;
  const rand = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const X = embs.map((e) => e.vector);
  const d2 = (a: number[], b: number[]) => a.reduce((acc, v, i) => acc + (v - (b[i] ?? 0)) ** 2, 0);
  const cents: number[][] = [X[Math.floor(rand() * X.length)]];
  while (cents.length < k) {
    const ds = X.map((x) => Math.min(...cents.map((c) => d2(x, c))));
    const tot = ds.reduce((a, b) => a + b, 0);
    let r = rand() * tot;
    let pick = 0;
    for (; pick < ds.length - 1; pick++) { r -= ds[pick]; if (r <= 0) break; }
    cents.push(X[pick]);
  }
  let assign = X.map(() => 0);
  for (let it = 0; it < 50; it++) {
    const next = X.map((x) => { let b = 0; cents.forEach((c, j) => { if (d2(x, c) < d2(x, cents[b])) b = j; }); return b; });
    const changed = next.some((v, i) => v !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const mem = X.filter((_, i) => assign[i] === j);
      if (mem.length) cents[j] = mem[0].map((_, d) => mem.reduce((a, m) => a + m[d], 0) / mem.length);
    }
    if (!changed && it > 0) break;
  }
  return { tags: embs.map((e, i) => ({ rowId: e.rowId, label: `cluster ${assign[i] + 1}` })), centroids: cents };
}

/** 2-D projection for the scatter (power-iteration PCA). Display only. */
export function pca2(vectors: number[][]): Array<[number, number]> {
  if (!vectors.length) return [];
  const d = vectors[0].length;
  const mean = Array.from({ length: d }, (_, j) => vectors.reduce((a, v) => a + v[j], 0) / vectors.length);
  const C = vectors.map((v) => v.map((x, j) => x - mean[j]));
  const comps: number[][] = [];
  for (let c = 0; c < 2; c++) {
    let u = Array.from({ length: d }, (_, j) => (j === c ? 1 : 0.1 * (j + 1)));
    for (let it = 0; it < 60; it++) {
      const proj = C.map((row) => row.reduce((a, x, j) => a + x * u[j], 0));
      let nu = Array.from({ length: d }, (_, j) => C.reduce((a, row, i) => a + row[j] * proj[i], 0));
      for (const p of comps) { const dot = nu.reduce((a, x, j) => a + x * p[j], 0); nu = nu.map((x, j) => x - dot * p[j]); }
      const n = Math.hypot(...nu) || 1;
      u = nu.map((x) => x / n);
    }
    comps.push(u);
  }
  return C.map((row) => [row.reduce((a, x, j) => a + x * comps[0][j], 0), row.reduce((a, x, j) => a + x * comps[1][j], 0)]);
}

/** P11 tool_3 rank: r1 + r8 + r30 → r31 reordered rows. */
export function rankRows(rows: Row[], preds: Prediction[], key: SortKey, humanLabels: HumanLabel[] = []): Row[] {
  if (key === 'original') return rows;
  const p = new Map(preds.map((x) => [x.rowId, x]));
  const h = new Map(humanLabels.map((x) => [x.rowId, x.label]));
  const conf = (r: Row) => { const x = p.get(r.id); return !x ? -1 : x.abstain ? 0 : x.confidence; };
  const entropyOf = (r: Row) => { const x = p.get(r.id); if (!x || x.abstain) return 99; return -x.probs.reduce((a, q) => a + (q > 0 ? q * Math.log(q) : 0), 0); };
  const sorted = [...rows];
  switch (key) {
    case 'uncertain-first': sorted.sort((a, b) => entropyOf(b) - entropyOf(a)); break;
    case 'confident-first': sorted.sort((a, b) => conf(b) - conf(a)); break;
    case 'label': sorted.sort((a, b) => (p.get(a.id)?.label ?? '').localeCompare(p.get(b.id)?.label ?? '') || conf(b) - conf(a)); break;
    case 'unlabeled-first': sorted.sort((a, b) => Number(h.has(a.id)) - Number(h.has(b.id)) || entropyOf(b) - entropyOf(a)); break;
    case 'disagreement': {
      const dis = (r: Row) => { const g = h.get(r.id); const x = p.get(r.id); return g && x && !x.abstain && x.label !== g ? 1 : 0; };
      sorted.sort((a, b) => dis(b) - dis(a) || conf(b) - conf(a));
      break;
    }
  }
  return sorted;
}

/** Label mapping chosen in the schema editor: old label → new label, or null to delete. */
export type LabelMapping = Record<string, string | null>;

/** P7 human modify (LF part): r6 → r17, LFs rewritten for the new schema; LFs of deleted labels dropped. */
export function remapLFs(lfs: LabelingFunction[], mapping: LabelMapping, newSchema: Schema): LabelingFunction[] {
  const out = new Map<string, LabelingFunction>();
  for (const lf of lfs) {
    const old = lfLabel(lf.code);
    if (old === null) continue;
    const target = old in mapping ? mapping[old] : newSchema.labels.includes(old) ? old : null;
    if (!target || !newSchema.labels.includes(target)) continue;
    const code = target === old ? lf.code : relabelLF(lf.code, target);
    out.set(lfId(code), { ...lf, id: lfId(code), code });
  }
  return [...out.values()];
}

/** P7 tool_1 assign: r3_1 + r2_2 → r3_2 human labels mapped onto the new schema. */
export function remapLabels(labels: HumanLabel[], mapping: LabelMapping, newSchema: Schema): HumanLabel[] {
  return labels
    .map((l) => ({ rowId: l.rowId, label: (l.label in mapping ? mapping[l.label] : l.label) ?? '' }))
    .filter((l) => newSchema.labels.includes(l.label));
}
