// timeline_1..8: the edited sequence, kept as a version history so undo (process 14) can restore earlier versions.
import type { Timeline, TimelineClip, Video } from "../../shared/types.ts";

export interface TimelineHistory {
  versions: Timeline[]; // last = current
}

export const emptyHistory = (): TimelineHistory => ({ versions: [{ clips: [] }] });
export const current = (h: TimelineHistory): Timeline => h.versions[h.versions.length - 1];

export function commit(h: TimelineHistory, next: Timeline): TimelineHistory {
  return { versions: [...h.versions, next].slice(-100) };
}

/** Process 14: undo_command → restore the previous version. */
export function undo(h: TimelineHistory): TimelineHistory {
  return h.versions.length > 1 ? { versions: h.versions.slice(0, -1) } : h;
}

let counter = 0;
const newClipId = () => `c${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Process 8: selected_video_ids → appended clips covering each whole video. */
export function addToTimeline(t: Timeline, videos: Video[]): Timeline {
  return { clips: [...t.clips, ...videos.map((v) => ({ clipId: newClipId(), videoId: v.videoId, start: 0, end: v.duration }))] };
}

/** Process 13: removed_video_ids (clip ids) → timeline without them. */
export function removeClips(t: Timeline, clipIds: string[]): Timeline {
  return { clips: t.clips.filter((c) => !clipIds.includes(c.clipId)) };
}

/** Process 10: human reorders by drag and drop. */
export function moveClip(t: Timeline, from: number, to: number): Timeline {
  const clips = [...t.clips];
  const [c] = clips.splice(from, 1);
  clips.splice(to, 0, c);
  return { clips };
}

/** Process 9: storyboard_video_order → reorder clips (stable for repeated videos). */
export function applyStoryboardOrder(t: Timeline, order: number[]): Timeline {
  const rank = (c: TimelineClip) => {
    const i = order.indexOf(c.videoId);
    return i < 0 ? order.length : i;
  };
  return { clips: t.clips.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c) };
}

/** Processes 11/12: trim_bounds → clip start/end. */
export function setTrim(t: Timeline, clipId: string, start: number, end: number): Timeline {
  return { clips: t.clips.map((c) => (c.clipId === clipId ? { ...c, start, end } : c)) };
}

export function totalDuration(t: Timeline): number {
  return t.clips.reduce((s, c) => s + Math.max(0, c.end - c.start), 0);
}
