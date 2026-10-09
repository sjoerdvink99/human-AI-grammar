import type { RecommendedKeyword } from "../types";
import { promptContains } from "./keywords";

/**
 * [tool match] candidate_keywords* + prompt + image_clusters -> recommended_keywords* + keyword_cluster_links
 * Drops candidates already present in the user's prompt and links each remaining
 * keyword to the clusters it was mined from.
 */
export function recommendKeywords(
  prompt: string,
  clusterCandidates: { clusterId: string; keywords: { keyword: string; importance: number }[] }[],
  perCluster = 3,
): { perCluster: Map<string, { keyword: string; importance: number }[]>; recommended: RecommendedKeyword[] } {
  const per = new Map<string, { keyword: string; importance: number }[]>();
  const agg = new Map<string, RecommendedKeyword>();
  for (const c of clusterCandidates) {
    const kept = c.keywords.filter((k) => !promptContains(prompt, k.keyword)).slice(0, perCluster);
    per.set(c.clusterId, kept);
    for (const k of kept) {
      const r = agg.get(k.keyword) ?? { keyword: k.keyword, importance: 0, clusterIds: [] };
      r.importance = Math.max(r.importance, k.importance);
      r.clusterIds.push(c.clusterId);
      agg.set(k.keyword, r);
    }
  }
  const recommended = [...agg.values()].sort((a, b) => b.importance - a.importance);
  const max = recommended[0]?.importance || 1;
  recommended.forEach((r) => (r.importance = r.importance / max));
  return { perCluster: per, recommended };
}
