// tool_1 evaluate: deterministic interest decision from the sensed labels.
import type { AudioType, DetectedObject, Emotion, Gaze, Interest, SceneTransition } from './types.ts';

export const POSITIVE_EMOTIONS: Emotion[] = ['happy', 'excited', 'surprised', 'curious'];
export const NOTABLE_AUDIO: AudioType[] = ['music', 'birds', 'water', 'animals', 'bells', 'crowd', 'nature'];
export const GAZE_DWELL_MS = 1500;
export const INTEREST_THRESHOLD = 3;

export interface InterestInput {
  gaze: Gaze | null;
  interestCategories: string[];
  detectedObjects: DetectedObject[];
  speechEmotion: Emotion;
  audioTypes: AudioType[];
  sceneTransition: SceneTransition;
}

export function tool1EvaluateInterest(s: InterestInput): { interest: Interest; score: number; reasons: string[] } {
  let score = 0;
  const reasons: string[] = [];
  const cats = new Set(s.interestCategories);
  const matching = s.detectedObjects.filter((o) => o.matchesInterest && cats.has(o.matchesInterest));
  if (matching.length) {
    score += 2;
    reasons.push(`matches interest: ${matching.map((o) => `${o.name} (${o.matchesInterest})`).join(', ')}`);
    if (matching.some((o) => o.atGaze)) {
      score += 1;
      reasons.push('looking at a matching object');
    }
  }
  if (s.gaze && s.gaze.dwellMs >= GAZE_DWELL_MS) {
    score += 1;
    reasons.push(`gaze dwelled ${(s.gaze.dwellMs / 1000).toFixed(1)} s`);
  }
  if (POSITIVE_EMOTIONS.includes(s.speechEmotion)) {
    score += 1;
    reasons.push(`speech sounds ${s.speechEmotion}`);
  }
  const notable = s.audioTypes.filter((a) => NOTABLE_AUDIO.includes(a));
  if (notable.length) {
    score += 1;
    reasons.push(`notable sound: ${notable.join(', ')}`);
  }
  if (s.sceneTransition === 'new_scene') {
    score += 1;
    reasons.push('new scene');
  }
  // A capture needs a reason tied to what is seen (an interest match or a long gaze), not only sound or mood.
  const visualReason = matching.length > 0 || (s.gaze?.dwellMs ?? 0) >= GAZE_DWELL_MS;
  const interest: Interest = score >= INTEREST_THRESHOLD && visualReason ? 'interesting' : 'not_interesting';
  return { interest, score, reasons };
}
