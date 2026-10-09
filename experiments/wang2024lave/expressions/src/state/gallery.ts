// gallery_1 (compose), gallery_2 (ranking applied, process 7), gallery_3 (timeline membership, process 8).
import type { Gallery, RankedVideo, Timeline, Video } from "../../shared/types.ts";

export interface Ranking {
  query: string;
  ranked: RankedVideo[];
}

/** tool_1 compose: one gallery item per video, in id order. */
export function composeGallery(videos: Video[]): Gallery {
  return { items: [...videos].sort((a, b) => a.videoId - b.videoId).map((v) => ({ videoId: v.videoId, inTimeline: false })) };
}

/** tool_1 modify with ranked_videos: sort by score and attach scores. */
export function applyRanking(g: Gallery, ranking: Ranking | null): Gallery {
  if (!ranking) return g;
  const score = new Map(ranking.ranked.map((r) => [r.videoId, r.score]));
  const items = g.items
    .map((i) => ({ ...i, score: score.get(i.videoId) }))
    .sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity));
  return { items, query: ranking.query };
}

/** tool_1 modify after selection: mark which videos are in the timeline. */
export function markInTimeline(g: Gallery, t: Timeline): Gallery {
  const ids = new Set(t.clips.map((c) => c.videoId));
  return { ...g, items: g.items.map((i) => ({ ...i, inTimeline: ids.has(i.videoId) })) };
}
