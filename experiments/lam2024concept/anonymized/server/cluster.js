// tool_2 assign: numeric* -> label categorical* (cluster id per item; -1 = outlier).
// Average-linkage agglomerative clustering on cosine similarity, stopping when the best
// merge falls below `minSim` or `maxClusters` is reached; clusters smaller than
// `minSize` become outliers.
import { cosine } from './embed.js';

export function cluster(vectors, { minSim = 0.12, minSize = 2, maxClusters = 12 } = {}) {
  const n = vectors.length;
  if (n === 0) return [];
  const sim = vectors.map((a) => vectors.map((b) => cosine(a, b)));
  let groups = vectors.map((_, i) => [i]);
  const linkage = (g, h) => {
    let s = 0;
    for (const i of g) for (const j of h) s += sim[i][j];
    return s / (g.length * h.length);
  };
  while (groups.length > 1) {
    let best = -Infinity, bi = -1, bj = -1;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        const s = linkage(groups[i], groups[j]);
        if (s > best) { best = s; bi = i; bj = j; }
      }
    }
    const big = groups.filter((g) => g.length >= minSize).length;
    if (best < minSim && big <= maxClusters) break;
    groups[bi] = groups[bi].concat(groups[bj]);
    groups.splice(bj, 1);
  }
  const labels = new Array(n).fill(-1);
  groups
    .filter((g) => g.length >= minSize)
    .sort((a, b) => b.length - a.length)
    .slice(0, maxClusters)
    .forEach((g, k) => g.forEach((i) => { labels[i] = k; }));
  return labels;
}
