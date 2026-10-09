// Process 6, [tool_1 select]: microphone_levels* -> active_speaker (selection record).

export interface ActiveSpeaker {
  personId: string | null;
  since: number; // scene time when this speaker became active
}

export interface SpeakerParams {
  threshold: number; // smoothed level needed to count as speaking
  holdSeconds: number; // minimum time before switching to another speaker
}

export const DEFAULT_SPEAKER_PARAMS: SpeakerParams = { threshold: 0.3, holdSeconds: 1.5 };

/** Exponentially smoothed levels (state kept by caller). */
export function smoothLevels(prev: Record<string, number>, levels: Record<string, number>, dt: number, k = 5) {
  const a = 1 - Math.exp(-k * dt);
  const out: Record<string, number> = {};
  for (const id of Object.keys(levels)) out[id] = (prev[id] ?? 0) + (levels[id] - (prev[id] ?? 0)) * a;
  return out;
}

export function selectActiveSpeaker(smoothed: Record<string, number>, current: ActiveSpeaker, now: number, p: SpeakerParams = DEFAULT_SPEAKER_PARAMS): ActiveSpeaker {
  let best: string | null = null;
  let bestLevel = p.threshold;
  for (const [id, l] of Object.entries(smoothed)) {
    if (l > bestLevel) {
      best = id;
      bestLevel = l;
    }
  }
  if (best === current.personId) return current;
  // hold: keep current speaker for at least holdSeconds
  if (current.personId && now - current.since < p.holdSeconds) return current;
  // silence: keep last speaker on screen (no change) unless someone else talks
  if (best === null) return current;
  return { personId: best, since: now };
}
