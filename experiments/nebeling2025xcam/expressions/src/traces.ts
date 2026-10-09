// Process 11, [tool_1 extract]: scene_1 (position log) -> object_traces (per-object polylines).
import type { TraceSample } from './scene';

export interface ObjectTrace {
  objectId: string;
  points: { t: number; x: number; z: number }[];
  length: number; // metres travelled
}

/** Extract one polyline per object, dropping samples that did not move (minStep metres). */
export function extractTraces(samples: TraceSample[], from = -Infinity, to = Infinity, minStep = 0.02): ObjectTrace[] {
  const byId = new Map<string, ObjectTrace>();
  for (const s of samples) {
    if (s.t < from || s.t > to) continue;
    for (const [id, [x, z]] of Object.entries(s.pos)) {
      let tr = byId.get(id);
      if (!tr) byId.set(id, (tr = { objectId: id, points: [], length: 0 }));
      const last = tr.points[tr.points.length - 1];
      if (!last) tr.points.push({ t: s.t, x, z });
      else {
        const d = Math.hypot(x - last.x, z - last.z);
        if (d >= minStep) {
          tr.points.push({ t: s.t, x, z });
          tr.length += d;
        }
      }
    }
  }
  return [...byId.values()];
}

/** Position of an object at time t (step-wise from its trace). */
export function positionAt(tr: ObjectTrace, t: number) {
  let p = tr.points[0];
  for (const q of tr.points) {
    if (q.t > t) break;
    p = q;
  }
  return p;
}
