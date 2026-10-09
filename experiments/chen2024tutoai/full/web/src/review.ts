// Process 4 helpers: AI defaults for each editing task (used by "Skip") and shared actions.
import { addFrames, getState, setState } from './store';
import { cropFrame, DEFAULT_BOX, FrameGrabber } from './lib/frames';
import { bestFrameFor } from './lib/objectFrames';
import { currentTime } from './player';
import type { ObjectImage } from './types';

export const TASKS = [
  { id: 'P4.1', title: 'Edit steps', hint: 'human modify → steps_2' },
  { id: 'P4.2', title: 'Choose thumbnails', hint: 'human select → thumbnails_1' },
  { id: 'P4.3', title: 'Objects & step links', hint: 'human modify → objects_2, step_objects_2' },
  { id: 'P4.4', title: 'Choose object images', hint: 'human select → object_images_1' },
  { id: 'P4.5', title: 'Crop objects', hint: 'human modify → object_regions_2' },
  { id: 'P4.6–7', title: 'Dependencies', hint: 'tool_2 compose → dependencies_2, human modify → dependencies_3' },
  { id: 'P4.8', title: 'Tutorial', hint: 'tool_3 translate → tutorial_1' },
] as const;

export function defaultThumbnails(): Record<string, string> {
  const s = getState();
  const out: Record<string, string> = {};
  for (const st of s.steps_2 ?? []) {
    const c = candidatesForStep(st.id);
    if (c.length) out[st.id] = c[Math.floor((c.length - 1) / 2)];
  }
  return out;
}

/** thumbnail_candidates_1 for a step; for steps the creator added, candidates inside its time range. */
export function candidatesForStep(stepId: string): string[] {
  const s = getState();
  const own = [...(s.thumbnail_candidates_1?.[stepId] ?? []), ...(s.creator_frames[stepId] ?? [])];
  if (own.length) return own;
  const st = s.steps_2?.find((x) => x.id === stepId);
  if (!st) return [];
  const all = Object.values(s.thumbnail_candidates_1 ?? {}).flat();
  return all.filter((k) => s.frames[k] && s.frames[k].time >= st.start && s.frames[k].time <= st.end);
}

export function framesForObject(objectId: string): string[] {
  const s = getState();
  return [...(s.object_frames_1?.[objectId] ?? []), ...(s.creator_frames[objectId] ?? [])];
}

export function regionFor(objectId: string, frameKey: string) {
  return getState().object_regions_2?.[objectId]?.[frameKey] ?? null;
}

export async function selectObjectImage(objectId: string, frameKey: string) {
  const s = getState();
  const f = s.frames[frameKey];
  if (!f) return;
  const img: ObjectImage = { frameKey, dataUrl: await cropFrame(f.dataUrl, regionFor(objectId, frameKey) ?? DEFAULT_BOX) };
  setState((st) => ({ object_images_1: { ...st.object_images_1, [objectId]: img } }));
}

export async function defaultObjectImages(): Promise<Record<string, ObjectImage>> {
  const s = getState();
  const out: Record<string, ObjectImage> = {};
  for (const o of s.objects_2 ?? []) {
    const k = bestFrameFor(o.id, { [o.id]: framesForObject(o.id) }, s.object_regions_2 ?? {});
    if (k && s.frames[k]) out[o.id] = { frameKey: k, dataUrl: await cropFrame(s.frames[k].dataUrl, regionFor(o.id, k) ?? DEFAULT_BOX) };
  }
  return out;
}

/** Re-crop all object images from the current regions (after object_regions changes). */
export async function recropObjectImages() {
  const s = getState();
  const next: Record<string, ObjectImage> = {};
  for (const [id, img] of Object.entries(s.object_images_1)) {
    const f = s.frames[img.frameKey];
    next[id] = f ? { frameKey: img.frameKey, dataUrl: await cropFrame(f.dataUrl, regionFor(id, img.frameKey) ?? DEFAULT_BOX) } : img;
  }
  setState({ object_images_1: next });
}

let grabber: FrameGrabber | null = null;
/** Capture the player's current frame for a step or object the AI gave no frames for. */
export async function captureCurrentFrame(ownerId: string): Promise<string | null> {
  const v = getState().video_1;
  if (!v) return null;
  if (!grabber) grabber = new FrameGrabber(v.url);
  const f = await grabber.grab(currentTime(), 768);
  addFrames([f]);
  setState((st) => ({ creator_frames: { ...st.creator_frames, [ownerId]: [...new Set([...(st.creator_frames[ownerId] ?? []), f.key])] } }));
  return f.key;
}

let nextId = 1000;
export const newId = (prefix: string) => `${prefix}${nextId++}`;
