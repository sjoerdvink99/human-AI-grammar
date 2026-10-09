// Client for the model steps served by the backend.
import type { ObjectBox, ObjectClass, Plane } from '../shared/types.ts';

async function post<T>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j as T;
}

/** P1 [model_1 assign] */
export function assignObjectClass(frameWithOutline: string, plane: Plane) {
  return post<{ objectClass: ObjectClass; confidence: number; reason: string }>('/api/assign', {
    frameWithOutline,
    plane: { bbox: plane.bbox, orientation: plane.orientation, color: plane.color },
  });
}

/** P3 [model_2 extract] */
export function extractObjectBoxes(frame: string, action: { x: number; y: number }, gameState: { turn: number; score: number }) {
  return post<{ objects: ObjectBox[] }>('/api/extract-boxes', { frame, action, gameState }).then((r) => r.objects);
}
