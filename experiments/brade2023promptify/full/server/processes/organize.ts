/**
 * Process 9 — Position images by similarity, Process 10 — Cluster positioned images,
 * Process 13 — Extract cluster modifiers.
 */
import { pca2d, scaleToCanvas } from '../tools/projection.js';
import { clusterPositions } from '../tools/clustering.js';
import { imageCaption, imageEmbedding, mapLimit } from './images.js';
import { matchKeywords } from './refine.js';
import type {
  ClusterMemberships,
  ClusterModifierSet,
  ClusterModifiersResponse,
  ImageLayout,
  ImageModifierSet,
} from '../../shared/types.js';

/** Base spread in canvas px grows with the number of images so thumbnails don't pile up. */
export const spreadFor = (n: number) => 260 * Math.sqrt(Math.max(1, n));

export async function positionBySimilarity(ids: string[]): Promise<ImageLayout> {
  const embeddings = await Promise.all(ids.map(imageEmbedding)); // model_4 translate
  const projected = pca2d(embeddings); // tool_3 translate
  const scaled = scaleToCanvas(projected, spreadFor(ids.length)); // tool_1 modify
  return Object.fromEntries(ids.map((id, i) => [id, { x: scaled[i][0], y: scaled[i][1] }]));
}

export function clusterLayout(layout: ImageLayout, k?: number): ClusterMemberships {
  const ids = Object.keys(layout);
  const { assign } = clusterPositions(
    ids.map((id) => [layout[id].x, layout[id].y]),
    k,
  ); // tool_4 assign
  return Object.fromEntries(ids.map((id, i) => [id, assign[i]]));
}

export const N_IMAGE_KEYWORDS = 10;
export const N_CLUSTER_MODIFIERS = 12;

/** tool_1 extract: modifiers per cluster (by frequency) and modifiers unique to each cluster. */
export function extractClusterModifiers(
  sets: ImageModifierSet[],
  memberships: ClusterMemberships,
): { clusterModifierSets: ClusterModifierSet[]; uniqueClusterModifierSets: ClusterModifierSet[] } {
  const clusters = [...new Set(sets.map((s) => memberships[s.imageId]))].sort((a, b) => a - b);
  const counts = new Map<number, Map<string, number>>();
  for (const c of clusters) counts.set(c, new Map());
  for (const s of sets) {
    const m = counts.get(memberships[s.imageId])!;
    for (const mod of s.modifiers) m.set(mod, (m.get(mod) ?? 0) + 1);
  }
  const ranked = (m: Map<string, number>, keep: (mod: string) => boolean) =>
    [...m.entries()]
      .filter(([mod]) => keep(mod))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, N_CLUSTER_MODIFIERS)
      .map(([modifier, count]) => ({ modifier, count }));
  const clusterModifierSets = clusters.map((c) => ({ cluster: c, modifiers: ranked(counts.get(c)!, () => true) }));
  const uniqueClusterModifierSets = clusters.map((c) => ({
    cluster: c,
    modifiers: ranked(counts.get(c)!, (mod) => clusters.every((o) => o === c || !counts.get(o)!.has(mod))),
  }));
  return { clusterModifierSets, uniqueClusterModifierSets };
}

export async function clusterModifiers(memberships: ClusterMemberships): Promise<ClusterModifiersResponse> {
  const ids = Object.keys(memberships);
  const imageModifierSets = await mapLimit(ids, Number(process.env.CAPTION_CONCURRENCY ?? 4), async (id) => {
    const caption = await imageCaption(id); // model_5 generate~
    const modifiers = await matchKeywords(id, caption, N_IMAGE_KEYWORDS); // model_4 match
    return { imageId: id, caption, modifiers }; // tool_1 compose
  });
  return { imageModifierSets, ...extractClusterModifiers(imageModifierSets, memberships) };
}
