// tool_5: the video player as a deterministic tool.
// execute(r32) → r33 (play a clip); execute(r35) → r36 (playback action applied to r33).

export const PlaybackActions = ["play", "pause", "replay", "slower", "faster", "normal_speed", "back", "forward", "stop"] as const;
export type PlaybackAction = (typeof PlaybackActions)[number];

/** r33: artifact multimodal — the clip currently loaded in the player. */
export interface Clip {
  start: number;
  end: number;
  reason: string;
}

const RULES: [PlaybackAction, RegExp][] = [
  ["replay", /\b(replay|again|repeat|restart|start over|from the (start|beginning))\b/],
  ["normal_speed", /\b(normal|regular|reset) speed\b/],
  ["slower", /\b(slow(er)?( down)?|half speed)\b/],
  ["faster", /\b(fast(er)?|speed up|quicker)\b/],
  ["back", /\b(back|rewind|go back|previous)\b/],
  ["forward", /\b(forward|skip|ahead)\b/],
  ["stop", /\b(stop|close|exit|done|quit)\b/],
  ["pause", /\b(pause|hold|wait|freeze)\b/],
  ["play", /\b(play|resume|continue|go|start)\b/],
];

/** Parse a transcribed command into one playback action (null if none matches). */
export function parsePlaybackCommand(r35: string): PlaybackAction | null {
  const t = r35.toLowerCase();
  for (const [action, re] of RULES) if (re.test(t)) return action;
  return null;
}

export function playClip(video: HTMLVideoElement, r32: { start: number; end: number; reason: string }): Clip {
  video.currentTime = r32.start;
  video.playbackRate = 1;
  void video.play();
  return { start: r32.start, end: r32.end, reason: r32.reason };
}

/** Apply r36 to the player. Returns the new playback state label. */
export function applyAction(video: HTMLVideoElement, clip: Clip | null, a: PlaybackAction): void {
  const start = clip?.start ?? 0;
  switch (a) {
    case "play":
      if (clip && video.currentTime >= clip.end - 0.1) video.currentTime = start;
      void video.play();
      break;
    case "pause":
    case "stop":
      video.pause();
      break;
    case "replay":
      video.currentTime = start;
      void video.play();
      break;
    case "slower":
      video.playbackRate = Math.max(0.25, +(video.playbackRate - 0.25).toFixed(2));
      break;
    case "faster":
      video.playbackRate = Math.min(2, +(video.playbackRate + 0.25).toFixed(2));
      break;
    case "normal_speed":
      video.playbackRate = 1;
      break;
    case "back":
      video.currentTime = Math.max(start, video.currentTime - 5);
      break;
    case "forward":
      video.currentTime = Math.min(clip?.end ?? video.duration, video.currentTime + 5);
      break;
  }
}
