// tool_1 select — diverse sampling across input_clusters.
import type { DatasetInput } from '../shared/types';

/**
 * Round-robin over clusters (largest first, shuffled within each cluster) so that the sample
 * draws from as many distinct clusters as possible. `exclude` ids are skipped.
 */
export function diverseSample(
  inputs: DatasetInput[],
  clusters: number[],
  count: number,
  exclude: Set<string> = new Set(),
  rand: () => number = Math.random,
): DatasetInput[] {
  const byCluster = new Map<number, DatasetInput[]>();
  inputs.forEach((input, i) => {
    if (exclude.has(input.id)) return;
    const c = clusters[i] ?? 0;
    if (!byCluster.has(c)) byCluster.set(c, []);
    byCluster.get(c)!.push(input);
  });
  const pools = [...byCluster.values()]
    .map((pool) => shuffle(pool, rand))
    .sort((a, b) => b.length - a.length);
  // Start the round-robin at a random cluster so repeated requests vary.
  const offset = pools.length ? Math.floor(rand() * pools.length) : 0;
  const ordered = [...pools.slice(offset), ...pools.slice(0, offset)];
  const out: DatasetInput[] = [];
  while (out.length < count && ordered.some((p) => p.length)) {
    for (const pool of ordered) {
      if (out.length >= count) break;
      const item = pool.shift();
      if (item) out.push(item);
    }
  }
  return out;
}

function shuffle<T>(xs: T[], rand: () => number): T[] {
  const a = xs.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
