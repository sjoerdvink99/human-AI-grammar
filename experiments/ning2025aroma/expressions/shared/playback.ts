// Process 7, tool_5 execute: deterministic interpretation of a playback_instruction.
import type { PlaybackState } from './types';

export type PlaybackAction =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'stop' }
  | { type: 'replay' }
  | { type: 'seek_relative'; seconds: number }
  | { type: 'rate'; factor: number }
  | { type: 'rate_reset' }
  | { type: 'mute'; muted: boolean };

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fifteen: 15, twenty: 20, thirty: 30,
};

function secondsIn(text: string, fallback: number): number {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?\b/);
  if (m) return parseFloat(m[1]);
  for (const [w, n] of Object.entries(NUMBER_WORDS)) {
    if (new RegExp(`\\b${w}\\b`).test(text)) return n;
  }
  return fallback;
}

/** Parse a transcribed playback instruction into an action, or null if not understood. */
export function parsePlaybackInstruction(raw: string): PlaybackAction | null {
  const text = raw.toLowerCase().replace(/[^a-z0-9.\s]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  if (/\b(unmute|sound on)\b/.test(text)) return { type: 'mute', muted: false };
  if (/\b(mute|sound off|quiet)\b/.test(text)) return { type: 'mute', muted: true };
  if (/\b(replay|again|restart|start over|from the (start|beginning)|repeat)\b/.test(text)) return { type: 'replay' };
  if (/\b(normal speed|regular speed|reset speed)\b/.test(text)) return { type: 'rate_reset' };
  if (/\b(slow(er)?( down)?|half speed)\b/.test(text)) return { type: 'rate', factor: 0.75 };
  if (/\b(fast(er)?|speed up|quick(er)?)\b/.test(text)) return { type: 'rate', factor: 1.25 };
  if (/\b(back|rewind|go back|backward)\b/.test(text)) return { type: 'seek_relative', seconds: -secondsIn(text, 5) };
  if (/\b(forward|skip|ahead)\b/.test(text)) return { type: 'seek_relative', seconds: secondsIn(text, 5) };
  if (/\b(stop|close|end)\b/.test(text)) return { type: 'stop' };
  if (/\b(pause|hold|wait|freeze)\b/.test(text)) return { type: 'pause' };
  if (/\b(play|resume|continue|go|start|unpause)\b/.test(text)) return { type: 'play' };
  return null;
}

/** Minimal interface of the clip player that tool_5 drives. */
export interface ClipController {
  play(): void;
  pause(): void;
  stop(): void;
  replay(): void;
  seekRelative(seconds: number): void;
  setRate(rate: number): void;
  getRate(): number;
  setMuted(muted: boolean): void;
  getState(): PlaybackState;
}

/** Execute an action on the clip and return the resulting playback_state. */
export function executePlayback(action: PlaybackAction, c: ClipController): PlaybackState {
  switch (action.type) {
    case 'play': c.play(); return 'playing';
    case 'pause': c.pause(); return 'paused';
    case 'stop': c.stop(); return 'ended';
    case 'replay': c.replay(); return 'playing';
    case 'seek_relative': c.seekRelative(action.seconds); return c.getState();
    case 'rate': c.setRate(Math.min(2, Math.max(0.25, c.getRate() * action.factor))); return c.getState();
    case 'rate_reset': c.setRate(1); return c.getState();
    case 'mute': c.setMuted(action.muted); return c.getState();
  }
}
