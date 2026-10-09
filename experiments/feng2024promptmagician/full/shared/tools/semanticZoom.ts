import type { ClusterLevel } from "../types";

/**
 * [tool modify] exploration_region + image_clusters -> browser
 * Chooses the dendrogram cut for a zoom factor and the number of images revealed per cluster.
 */
export function semanticZoomLevel(zoom: number, levels: ClusterLevel[]) {
  if (levels.length === 0) return { levelIndex: -1, perCluster: 0 };
  const idx = Math.max(0, Math.min(levels.length - 1, Math.floor(Math.log2(Math.max(1, zoom)))));
  const perCluster = Math.round(2 + 3 * Math.max(0, zoom - 1) ** 1.3);
  return { levelIndex: idx, perCluster };
}

/** Ids of images visible at this zoom: the top representatives of each cluster plus always-visible ids. */
export function visibleIds(levels: ClusterLevel[], zoom: number, always: Set<string>): Set<string> {
  const { levelIndex, perCluster } = semanticZoomLevel(zoom, levels);
  const out = new Set(always);
  if (levelIndex < 0) return out;
  for (const c of levels[levelIndex].clusters) c.members.slice(0, perCluster).forEach((m) => out.add(m));
  return out;
}

/** [tool extract] inspected_image -> image_metadata */
export function imageMetadata(item: {
  id: string; kind: string; prompt: string; guidanceScale: number; seed: number; steps: number; sampler: string; similarity?: number;
}) {
  return {
    source: item.kind === "generated" ? "Generated (model_1)" : "DiffusionDB (retrieved)",
    prompt: item.prompt,
    guidanceScale: item.guidanceScale,
    seed: item.seed,
    steps: item.steps,
    sampler: item.sampler,
    similarity: item.similarity,
  };
}
