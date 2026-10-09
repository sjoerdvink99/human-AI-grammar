import type { Detection, SoundScore } from '../types.js';

export const SOUNDING_THRESHOLD = 0.4;

/** tool select (process 1): keep detections likely to be sound sources (sounding_boxes), best first. */
export function selectSoundingBoxes(
  detections: Detection[], scores: SoundScore[], threshold = SOUNDING_THRESHOLD,
): (Detection & { score: number; likelySound: string | null })[] {
  const byId = new Map(scores.map((s) => [s.detectionId, s]));
  return detections
    .map((d) => ({ ...d, score: byId.get(d.id)?.score ?? 0, likelySound: byId.get(d.id)?.likelySound ?? null }))
    .filter((d) => d.score >= threshold)
    .sort((a, b) => b.score - a.score);
}
