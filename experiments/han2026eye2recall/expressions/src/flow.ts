// tool_2 select: choose photo_1 from photos_1* (process 1) and next_photo_1 (process 3).
import type { Photo } from './types';

/** Process 1: pick the photo to view — the requested one if present, else the first not yet discussed. */
export function selectPhoto(photos: Photo[], done: Set<string>, requestedId?: string): Photo | null {
  if (requestedId) {
    const p = photos.find((x) => x.id === requestedId);
    if (p) return p;
  }
  return photos.find((p) => !done.has(p.id)) ?? null;
}

/** Process 3: the next photo after the current one that has not been discussed yet (wrapping around). */
export function selectNextPhoto(photos: Photo[], current: Photo, done: Set<string>): Photo | null {
  const i = photos.findIndex((p) => p.id === current.id);
  for (let k = 1; k <= photos.length; k++) {
    const p = photos[(i + k) % photos.length];
    if (!done.has(p.id) && p.id !== current.id) return p;
  }
  return null;
}
