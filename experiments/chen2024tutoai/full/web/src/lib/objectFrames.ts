// P2.2 [model_3 extract]: video_1 + transcript_1 + objects_1 -> object_frames_1 + object_regions_1
// Frames for each object are chosen where the transcript mentions it (the
// detector then locates the object in those frames).
import type { Frame, ObjectRegions, TranscriptSegment, TutorialObject } from '../types';
import type { FrameGrabber } from './frames';
import { frameKey } from './frames';
import { mentions } from './match';
import { api } from '../api';

export function objectFrameTimes(objects: TutorialObject[], transcript: TranscriptSegment[], duration: number, perObject = 3): Record<string, number[]> {
  const names = objects.map((o) => o.name);
  const out: Record<string, number[]> = {};
  for (const o of objects) {
    const hits = transcript.filter((s) => mentions(s.text, o.name, names));
    let times = hits.map((s) => Math.min(duration - 0.1, (s.start + s.end) / 2));
    if (times.length > perObject) {
      // spread over the mentions
      times = Array.from({ length: perObject }, (_, i) => times[Math.round((i * (times.length - 1)) / (perObject - 1))]);
    }
    if (!times.length) times = Array.from({ length: perObject }, (_, i) => (duration * (i + 1)) / (perObject + 1));
    // snap to 0.5 s so objects share frames
    out[o.id] = [...new Set(times.map((t) => Math.round(t * 2) / 2))];
  }
  return out;
}

export async function extractObjectRegions(
  grabber: FrameGrabber,
  objects: TutorialObject[],
  transcript: TranscriptSegment[],
  duration: number,
  onProgress?: (f: number) => void,
): Promise<{ objectFrames: Record<string, string[]>; frames: Frame[]; regions: ObjectRegions }> {
  const times = objectFrameTimes(objects, transcript, duration);
  const objectFrames: Record<string, string[]> = {};
  const byFrame = new Map<string, { time: number; objectIds: string[] }>();
  for (const o of objects) {
    objectFrames[o.id] = times[o.id].map(frameKey);
    for (const t of times[o.id]) {
      const k = frameKey(t);
      if (!byFrame.has(k)) byFrame.set(k, { time: t, objectIds: [] });
      byFrame.get(k)!.objectIds.push(o.id);
    }
  }
  const frames: Frame[] = [];
  for (const { time } of byFrame.values()) frames.push(await grabber.grab(time, 768));
  onProgress?.(0.15);

  const nameOf = new Map(objects.map((o) => [o.id, o.name]));
  const regions: ObjectRegions = Object.fromEntries(objects.map((o) => [o.id, {}]));
  const chunks: Frame[][] = [];
  for (let i = 0; i < frames.length; i += 4) chunks.push(frames.slice(i, i + 4));
  let done = 0;
  const runChunk = async (chunk: Frame[]) => {
    const payload = chunk.map((f) => ({ id: f.key, dataUrl: f.dataUrl, objects: byFrame.get(f.key)!.objectIds.map((id) => nameOf.get(id)!) }));
    let res: Record<string, Record<string, any>> = {};
    try {
      res = (await api<{ regions: typeof res }>('/api/detect', { frames: payload })).regions;
    } catch (e) {
      console.warn('detection failed for chunk', e);
    }
    for (const f of chunk) {
      for (const id of byFrame.get(f.key)!.objectIds) regions[id][f.key] = res[f.key]?.[nameOf.get(id)!] ?? null;
    }
    onProgress?.(0.15 + (0.85 * ++done) / chunks.length);
  };
  // a few detector calls in parallel
  const pool = 3;
  let next = 0;
  await Promise.all(Array.from({ length: pool }, async () => { while (next < chunks.length) await runChunk(chunks[next++]); }));
  return { objectFrames, frames, regions };
}

/** Default object_images choice: the frame with the highest-scoring detection. */
export function bestFrameFor(objectId: string, objectFrames: Record<string, string[]>, regions: ObjectRegions): string | null {
  const keys = objectFrames[objectId] ?? [];
  let best: string | null = keys[0] ?? null;
  let bestScore = -1;
  for (const k of keys) {
    const b = regions[objectId]?.[k];
    const s = b ? (b.score ?? 0.5) : -0.5;
    if (s > bestScore) { bestScore = s; best = k; }
  }
  return best;
}
