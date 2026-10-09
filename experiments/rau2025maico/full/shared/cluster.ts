import type { ModelId, MonoSample } from './types.ts';
import { MODEL_IDS } from './types.ts';
import type { Metrics } from './metrics.ts';
import { bestKey } from './metrics.ts';

/** clustering_settings: the options for similarity-based clustering */
export interface ClusteringSettings {
  enabled: boolean;
  linkage: 'average' | 'complete' | 'single';
  k: number;
}

/**
 * [tool assign] — cluster_labels: agglomerative hierarchical clustering on the similarity
 * (distance) matrix, cut at k clusters. Labels are renumbered by cluster size (0 = largest).
 */
export function clusterSamples(dist: number[][], settings: Pick<ClusteringSettings, 'linkage' | 'k'>): number[] {
  const n = dist.length;
  if (n === 0) return [];
  let clusters: number[][] = Array.from({ length: n }, (_, i) => [i]);
  const k = Math.max(1, Math.min(settings.k, n));
  const linkDist = (a: number[], b: number[]) => {
    let agg = settings.linkage === 'single' ? Infinity : settings.linkage === 'complete' ? -Infinity : 0;
    for (const i of a)
      for (const j of b) {
        const d = dist[i][j];
        if (settings.linkage === 'single') agg = Math.min(agg, d);
        else if (settings.linkage === 'complete') agg = Math.max(agg, d);
        else agg += d;
      }
    return settings.linkage === 'average' ? agg / (a.length * b.length) : agg;
  };
  // cache of pairwise cluster distances
  let cache = new Map<string, number>();
  const key = (a: number[], b: number[]) => `${a[0]}|${b[0]}`;
  while (clusters.length > k) {
    let best = { i: 0, j: 1, d: Infinity };
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const kk = key(clusters[i], clusters[j]);
        let d = cache.get(kk);
        if (d === undefined) {
          d = linkDist(clusters[i], clusters[j]);
          cache.set(kk, d);
        }
        if (d < best.d) best = { i, j, d };
      }
    const merged = [...clusters[best.i], ...clusters[best.j]].sort((a, b) => a - b);
    const removedHeads = new Set([clusters[best.i][0], clusters[best.j][0]]);
    clusters = clusters.filter((_, idx) => idx !== best.i && idx !== best.j);
    clusters.push(merged);
    const next = new Map<string, number>();
    for (const [kk, v] of cache) {
      const [a, b] = kk.split('|').map(Number);
      if (!removedHeads.has(a) && !removedHeads.has(b)) next.set(kk, v);
    }
    cache = next;
  }
  clusters.sort((a, b) => b.length - a.length);
  const labels = new Array(n).fill(0);
  clusters.forEach((c, ci) => c.forEach((i) => (labels[i] = ci)));
  return labels;
}

/** One row of cluster_summaries */
export interface ClusterSummary {
  cluster: number;
  size: number;
  models: Record<ModelId, number>;
  meanTemperature: number;
  densities: number[]; // note density per sample, for distributions
  meanDensity: number;
  chroma: number[]; // mean pitch-class profile
  key: string;
  meanScaleFit: number;
  meanStepRatio: number;
  meanPitchRange: number;
  meanPitch: number;
}

/** [tool extract] — cluster_summaries for the selected clusters */
export function summarizeClusters(
  samples: MonoSample[],
  labels: Map<string, number>,
  metrics: Map<string, Metrics>,
  selected: number[],
): ClusterSummary[] {
  return selected.map((c) => {
    const members = samples.filter((s) => labels.get(s.id) === c);
    const ms = members.map((s) => metrics.get(s.id)!).filter(Boolean);
    const mean = (f: (m: Metrics) => number) => (ms.length ? ms.reduce((a, m) => a + f(m), 0) / ms.length : 0);
    const models = Object.fromEntries(MODEL_IDS.map((id) => [id, 0])) as Record<ModelId, number>;
    members.forEach((s) => models[s.model]++);
    const chroma = new Array(12).fill(0).map((_, i) => mean((m) => m.chroma[i]));
    return {
      cluster: c,
      size: members.length,
      models,
      meanTemperature: members.length ? members.reduce((a, s) => a + s.temperature, 0) / members.length : 0,
      densities: ms.map((m) => m.density),
      meanDensity: mean((m) => m.density),
      chroma,
      key: bestKey(chroma).key,
      meanScaleFit: mean((m) => m.scaleFit),
      meanStepRatio: mean((m) => m.stepRatio),
      meanPitchRange: mean((m) => m.pitchRange),
      meanPitch: mean((m) => m.meanPitch),
    };
  });
}
