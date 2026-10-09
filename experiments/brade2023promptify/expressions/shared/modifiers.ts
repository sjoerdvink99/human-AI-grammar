// Deterministic tool_1 compose / extract steps over keywords (P8, P13, P14).
import type { ClusterModifierSet, ImageModifierSet } from './types';

const norm = (s: string) => s.trim().toLowerCase();

/** P8 tool_1 compose: matched_keywords → image_modifiers (drop keywords already present in the prompt). */
export function composeImageModifiers(matchedKeywords: string[], imagePrompt: string): string[] {
  const prompt = norm(imagePrompt);
  const seen = new Set<string>();
  return matchedKeywords.filter((k) => {
    const n = norm(k);
    if (!n || seen.has(n) || prompt.includes(n)) return false;
    seen.add(n);
    return true;
  });
}

/** P13 tool_1 compose: images + cluster_memberships + image_keywords → image_modifier_sets. */
export function composeImageModifierSets(
  ids: string[],
  clusters: Record<string, number>,
  keywords: Record<string, string[]>,
): ImageModifierSet[] {
  return ids
    .filter((id) => keywords[id] && clusters[id] !== undefined)
    .map((id) => ({ id, cluster: clusters[id], modifiers: [...new Set(keywords[id].map(norm))] }));
}

/**
 * P13 tool_1 extract: image_modifier_sets → cluster_modifier_sets (keywords shared by at least
 * half of the cluster's images, ordered by frequency) and unique_cluster_modifier_sets
 * (keywords of the cluster that appear in no other cluster).
 */
export function extractClusterModifierSets(sets: ImageModifierSet[]): {
  clusterModifierSets: ClusterModifierSet[];
  uniqueClusterModifierSets: ClusterModifierSet[];
} {
  const clusters = [...new Set(sets.map((s) => s.cluster))].sort((a, b) => a - b);
  const counts = new Map<number, Map<string, number>>();
  for (const s of sets) {
    const m = counts.get(s.cluster) ?? new Map<string, number>();
    for (const k of s.modifiers) m.set(k, (m.get(k) ?? 0) + 1);
    counts.set(s.cluster, m);
  }
  const sizes = new Map(clusters.map((c) => [c, sets.filter((s) => s.cluster === c).length]));
  const clusterModifierSets = clusters.map((c) => {
    const m = counts.get(c)!;
    const size = sizes.get(c)!;
    const threshold = size <= 1 ? 1 : Math.ceil(size / 2);
    const modifiers = [...m.entries()]
      .filter(([, n]) => n >= threshold)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k]) => k);
    return { cluster: c, modifiers };
  });
  const uniqueClusterModifierSets = clusters.map((c) => {
    const others = new Set<string>();
    for (const [oc, m] of counts) if (oc !== c) for (const k of m.keys()) others.add(k);
    const m = counts.get(c)!;
    const modifiers = [...m.entries()]
      .filter(([k]) => !others.has(k))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([k]) => k);
    return { cluster: c, modifiers };
  });
  return { clusterModifierSets, uniqueClusterModifierSets };
}

/** P14 tool_1 extract: inspected image → cluster_modifiers (shared, not unique) + unique_cluster_modifiers of its cluster. */
export function extractForCluster(
  cluster: number | undefined,
  clusterSets: ClusterModifierSet[],
  uniqueSets: ClusterModifierSet[],
  imagePrompt: string,
): { clusterModifiers: string[]; uniqueClusterModifiers: string[] } {
  if (cluster === undefined) return { clusterModifiers: [], uniqueClusterModifiers: [] };
  const unique = uniqueSets.find((s) => s.cluster === cluster)?.modifiers ?? [];
  const common = clusterSets.find((s) => s.cluster === cluster)?.modifiers ?? [];
  return {
    clusterModifiers: composeImageModifiers(common.filter((k) => !unique.includes(k)), imagePrompt),
    uniqueClusterModifiers: composeImageModifiers(unique, imagePrompt),
  };
}
