// Shared handle to the visible video player (video_1 view).
let el: HTMLVideoElement | null = null;
let stopAt: number | null = null;

export function registerPlayer(v: HTMLVideoElement | null) {
  el = v;
  if (v) v.ontimeupdate = () => { if (stopAt !== null && v.currentTime >= stopAt) { v.pause(); stopAt = null; } };
}
export function playRange(start: number, end: number) {
  if (!el) return;
  el.currentTime = start;
  stopAt = end;
  void el.play();
}
export function seek(t: number) { if (el) { el.pause(); el.currentTime = t; stopAt = null; } }
export const currentTime = () => el?.currentTime ?? 0;
