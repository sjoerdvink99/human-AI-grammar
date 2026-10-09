// Process 2 — overview of where the model fails.
// (r10 + r8 + r9 + r5 + r6 + r2) -> [tool_5 evaluate] -> r11 -> [tool_4 extract] -> r12
// -> [tool_4 translate] -> r13 -> [tool_5 compose] -> r14 overview map + r15 cluster table
import type { ClusterStat, Region, Shape } from '../types.ts';
import { convexHull, errorColor } from './math.ts';

/** [tool_5 evaluate]: per-cluster performance table (r11). */
export function tool5EvaluateClusters(
  clusters: number[],
  predictions: string[],
  confidences: number[],
  labels: string[],
  embeddings: number[][],
  concepts: string[],
): ClusterStat[] {
  const ids = [...new Set(clusters)].sort((a, b) => a - b);
  return ids.map((c) => {
    const idx = clusters.map((x, i) => (x === c ? i : -1)).filter((i) => i >= 0);
    const correct = idx.filter((i) => predictions[i] === labels[i]).length;
    const mix = (arr: string[]) => idx.reduce<Record<string, number>>((m, i) => ((m[arr[i]] = (m[arr[i]] ?? 0) + 1), m), {});
    const meanConcept = concepts.map((_, k) => idx.reduce((s, i) => s + embeddings[i][k], 0) / idx.length);
    const topConcepts = meanConcept
      .map((value, k) => ({ concept: concepts[k], value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 3);
    return {
      cluster: c,
      n: idx.length,
      correct,
      accuracy: correct / idx.length,
      errorRate: 1 - correct / idx.length,
      meanConfidence: idx.reduce((s, i) => s + confidences[i], 0) / idx.length,
      classMix: mix(labels),
      predMix: mix(predictions),
      topConcepts,
    };
  });
}

/** [tool_4 extract]: cluster regions in the projection (r12). */
export function tool4ExtractRegions(projection: [number, number][], clusters: number[]): Region[] {
  return [...new Set(clusters)]
    .sort((a, b) => a - b)
    .map((c) => {
      const pts = projection.filter((_, i) => clusters[i] === c);
      const centroid: [number, number] = [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
      return { cluster: c, hull: convexHull(pts), centroid };
    });
}

/**
 * [tool_4 translate]: regions -> drawable shapes (r13). Hulls are padded outward from the centroid
 * and coloured by the cluster's error rate (from r11). Coordinates are in a 0..1000 viewBox.
 */
export function tool4RenderShapes(regions: Region[], stats: ClusterStat[]): Shape[] {
  const S = 1000;
  const pad = 0.035;
  return regions.map((r) => {
    const st = stats.find((s) => s.cluster === r.cluster)!;
    let pts = r.hull;
    if (pts.length < 3) {
      // Degenerate cluster: draw a small square around the centroid.
      const [cx, cy] = r.centroid;
      pts = [[cx - pad, cy - pad], [cx + pad, cy - pad], [cx + pad, cy + pad], [cx - pad, cy + pad]];
    } else {
      pts = pts.map(([x, y]) => {
        const dx = x - r.centroid[0];
        const dy = y - r.centroid[1];
        const d = Math.hypot(dx, dy) || 1;
        return [x + (dx / d) * pad, y + (dy / d) * pad];
      });
    }
    const map = (v: number) => (50 + v * (S - 100)).toFixed(1);
    const path = 'M' + pts.map(([x, y]) => `${map(x)},${map(y)}`).join('L') + 'Z';
    return { cluster: r.cluster, path, color: errorColor(st.errorRate) };
  });
}
