// [tool execute] — deterministic execution and selective undo of actions on `scene` state.
// Pure functions over SceneState so they can be tested without a renderer.
import type { Action, SceneObject, SceneState } from './types';

type Field = 'position' | 'rotation' | 'scale' | 'color' | 'material';
const FIELDS: Field[] = ['position', 'rotation', 'scale', 'color', 'material'];

export type RecordEntry =
  | { kind: 'added'; id: string }
  | { kind: 'modified'; id: string; field: Field; before: unknown; after: unknown }
  | { kind: 'deleted'; snapshot: SceneObject; index: number };

/** What one application of a suggestion changed; used by process 6 to undo only those changes. */
export interface ApplyRecord {
  entries: RecordEntry[];
  skipped: string[];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

export function slug(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 20) || 'object'
  );
}

export function newObjectId(state: SceneState, name: string): string {
  const base = slug(name);
  let n = 1;
  const ids = new Set(state.objects.map((o) => o.id));
  while (ids.has(`${base}_${n}`)) n++;
  return `${base}_${n}`;
}

/** Execute a suggestion's actions. Returns the record needed to undo exactly these changes. */
export function applyActions(state: SceneState, actions: Action[], defaultsFor: (assetId: string) => { color: string }): ApplyRecord {
  const rec: ApplyRecord = { entries: [], skipped: [] };
  for (const a of actions) {
    if (a.type === 'add') {
      if (!a.assetId) {
        rec.skipped.push(`add "${a.name}": no matched asset`);
        continue;
      }
      const obj: SceneObject = {
        id: newObjectId(state, a.name),
        assetId: a.assetId,
        name: a.name,
        position: clone(a.position),
        rotation: clone(a.rotation ?? [0, 0, 0]),
        scale: clone(a.scale ?? [1, 1, 1]),
        color: a.color ?? defaultsFor(a.assetId).color,
        material: a.material ?? 'matte',
      };
      state.objects.push(obj);
      rec.entries.push({ kind: 'added', id: obj.id });
    } else {
      const idx = state.objects.findIndex((o) => o.id === a.objectId);
      if (idx < 0) {
        rec.skipped.push(`${a.type} "${a.objectId}": object no longer exists`);
        continue;
      }
      const obj = state.objects[idx];
      if (a.type === 'delete') {
        rec.entries.push({ kind: 'deleted', snapshot: clone(obj), index: idx });
        state.objects.splice(idx, 1);
      } else {
        for (const f of FIELDS) {
          const v = a[f];
          if (v === undefined || same(obj[f], v)) continue;
          rec.entries.push({ kind: 'modified', id: obj.id, field: f, before: clone(obj[f]), after: clone(v) });
          (obj as unknown as Record<Field, unknown>)[f] = clone(v);
        }
      }
    }
  }
  return rec;
}

/**
 * Undo one applied suggestion, preserving changes made by other suggestions or manual edits:
 * a modified field is only reverted if it still holds the value this suggestion set;
 * an added object is removed (if still present); a deleted object is restored (if its id is free).
 */
export function undoRecord(state: SceneState, rec: ApplyRecord): string[] {
  const notes: string[] = [];
  for (const e of [...rec.entries].reverse()) {
    if (e.kind === 'added') {
      const i = state.objects.findIndex((o) => o.id === e.id);
      if (i >= 0) state.objects.splice(i, 1);
    } else if (e.kind === 'deleted') {
      if (state.objects.some((o) => o.id === e.snapshot.id)) notes.push(`${e.snapshot.id} already exists — not restored`);
      else state.objects.splice(Math.min(e.index, state.objects.length), 0, clone(e.snapshot));
    } else {
      const obj = state.objects.find((o) => o.id === e.id);
      if (!obj) continue;
      if (same(obj[e.field], e.after)) (obj as unknown as Record<Field, unknown>)[e.field] = clone(e.before);
      else notes.push(`${e.id}.${e.field} was changed afterwards — kept`);
    }
  }
  return notes;
}
