import type { ClusterAssignment, PredictionRow } from '../shared/types.js';
import { ancestors, depth, lookup, synsetLabel, wupSimilarity, type Synset } from './wordnet.js';

export const OTHER_LABEL = 'not in taxonomy';

/**
 * [tool_2 assign]: predictions_1 -> cluster_assignments_1.
 * Taxonomy-based semantic clustering: WordNet senses, Wu–Palmer similarity,
 * average-linkage agglomerative clustering down to `clusterCount` groups,
 * each labelled by the most widely shared, deepest common hypernym.
 */
export function assignClusters(predictions: PredictionRow[], clusterCount: number): ClusterAssignment[] {
  const words = [...new Set(predictions.map((p) => p.word))];
  const senses = new Map<string, Synset[]>();
  for (const w of words) senses.set(w, lookup(w));
  const known = words.filter((w) => senses.get(w)!.length > 0);
  const unknown = words.filter((w) => senses.get(w)!.length === 0);

  const n = known.length;
  const sim: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    sim[i][i] = 1;
    for (let j = i + 1; j < n; j++) {
      let best = 0;
      for (const a of senses.get(known[i])!) for (const b of senses.get(known[j])!) best = Math.max(best, wupSimilarity(a, b));
      sim[i][j] = sim[j][i] = best;
    }
  }

  // average-linkage agglomerative clustering
  let clusters: number[][] = known.map((_, i) => [i]);
  const target = Math.max(1, Math.min(clusterCount, n));
  const avg = (a: number[], b: number[]) => {
    let s = 0;
    for (const i of a) for (const j of b) s += sim[i][j];
    return s / (a.length * b.length);
  };
  while (clusters.length > target) {
    let bi = 0, bj = 1, bs = -1;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const s = avg(clusters[i], clusters[j]);
        if (s > bs) [bs, bi, bj] = [s, i, j];
      }
    clusters[bi] = clusters[bi].concat(clusters[bj]);
    clusters.splice(bj, 1);
  }

  // weight clusters by total probability so the biggest groups come first
  const mass = new Map<string, number>();
  for (const p of predictions) mass.set(p.word, (mass.get(p.word) ?? 0) + p.probability);
  const clusterMass = (c: number[]) => c.reduce((s, i) => s + (mass.get(known[i]) ?? 0), 0);
  clusters = clusters.sort((a, b) => clusterMass(b) - clusterMass(a));

  const out: ClusterAssignment[] = [];
  const usedLabels = new Map<string, number>();
  clusters.forEach((c, id) => {
    let label = labelFor(c.map((i) => senses.get(known[i])!), c.map((i) => known[i]));
    const seen = usedLabels.get(label) ?? 0;
    usedLabels.set(label, seen + 1);
    if (seen) label = `${label} (${seen + 1})`;
    for (const i of c) out.push({ word: known[i], clusterId: id, clusterLabel: label });
  });
  for (const w of unknown) out.push({ word: w, clusterId: clusters.length, clusterLabel: OTHER_LABEL });
  return out;
}

function labelFor(memberSenses: Synset[][], members: string[]): string {
  if (members.length === 1) return members[0];
  const count = new Map<string, number>();
  for (const ss of memberSenses) {
    const anc = new Set<string>();
    for (const s of ss) for (const k of ancestors(s).keys()) if (!k.startsWith('ROOT:')) anc.add(k);
    for (const k of anc) count.set(k, (count.get(k) ?? 0) + 1);
  }
  // deepest hypernym shared by at least 75% of the members
  const need = Math.ceil(members.length * 0.75);
  let best = '', bd = 0;
  for (const [k, c] of count) {
    const d = depth(k);
    if (c >= need && d > bd) [best, bd] = [k, d];
  }
  if (!best) return members.slice(0, 2).join(' / ') + '…';
  return synsetLabel(best);
}
