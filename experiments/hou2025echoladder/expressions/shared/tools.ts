// Deterministic [tool …] steps and validation of generative outputs.
import { assetBBoxSize, getAsset, ASSETS } from './assets.js';
import type {
  ActionOp, ActionSet, AddOp, AssetLabel, AssetQuery, ObjectParameters, Scene, SceneObject, Suggestion, Vec3,
} from './types.js';

/** [tool extract] scene → (object_parameters)* */
export function extractObjectParameters(scene: Scene): ObjectParameters[] {
  return scene.objects.map((o) => {
    const asset = getAsset(o.assetId);
    const bbox = asset ? assetBBoxSize(asset) : ([1, 1, 1] as Vec3);
    return {
      id: o.id,
      name: o.name,
      position: o.position.map((v) => +v.toFixed(2)) as Vec3,
      rotationY: Math.round(o.rotationY),
      scale: +o.scale.toFixed(2),
      ...(o.color ? { color: o.color } : {}),
      bboxSize: bbox.map((v) => +(v * o.scale).toFixed(2)) as Vec3,
    };
  });
}

/** [tool select] (actions)* → add_action: every add op that still needs an asset. */
export function selectAddActions(actions: ActionSet[]): { suggestionId: string; index: number; op: AddOp }[] {
  const out: { suggestionId: string; index: number; op: AddOp }[] = [];
  for (const a of actions) {
    a.ops.forEach((op, index) => {
      if (op.op === 'add' && !op.assetId) out.push({ suggestionId: a.suggestionId, index, op });
    });
  }
  return out;
}

/** Record needed to undo one executed action set (process 6). */
export interface UndoRecord {
  before: Record<string, SceneObject | null>; // null = object did not exist before
}

let idCounter = Date.now() % 100000;
export function newObjectId(): string {
  return `obj_${(idCounter++).toString(36)}`;
}

/** [tool execute] apply ops to the scene. Returns the new scene and an undo record. Unknown targets are skipped. */
export function executeActions(scene: Scene, ops: ActionOp[], labels: AssetLabel[] = []): { scene: Scene; undo: UndoRecord; skipped: string[] } {
  const objects = scene.objects.map((o) => ({ ...o, position: [...o.position] as Vec3 }));
  const before: Record<string, SceneObject | null> = {};
  const skipped: string[] = [];
  const remember = (o: SceneObject) => { if (!(o.id in before)) before[o.id] = { ...o, position: [...o.position] as Vec3 }; };
  for (const op of ops) {
    if (op.op === 'add') {
      if (!op.assetId || !getAsset(op.assetId)) { skipped.push(`add "${op.description}" (no matching asset)`); continue; }
      const id = newObjectId();
      const label = labels.find((l) => l.assetId === op.assetId);
      before[id] = null;
      objects.push({
        id, assetId: op.assetId, name: op.name || label?.name || op.description,
        position: [op.position[0], 0, op.position[2]], rotationY: op.rotationY ?? 0, scale: op.scale ?? 1,
      });
      continue;
    }
    const obj = objects.find((o) => o.id === op.target);
    if (!obj) { skipped.push(`${op.op} ${op.target} (not in scene)`); continue; }
    remember(obj);
    switch (op.op) {
      case 'move': obj.position = [op.position[0], Math.max(0, op.position[1] ?? obj.position[1]), op.position[2]]; break;
      case 'rotate': obj.rotationY = op.rotationY; break;
      case 'scale': obj.scale = clamp(op.scale, 0.1, 10); break;
      case 'recolor': obj.color = op.color; break;
      case 'remove': objects.splice(objects.indexOf(obj), 1); break;
    }
  }
  return { scene: { objects }, undo: { before }, skipped };
}

/** [tool execute] undo an executed action set: restore every object it touched. */
export function undoActions(scene: Scene, undo: UndoRecord): Scene {
  let objects = [...scene.objects];
  for (const [id, prev] of Object.entries(undo.before)) {
    const i = objects.findIndex((o) => o.id === id);
    if (prev === null) { if (i >= 0) objects.splice(i, 1); }
    else if (i >= 0) objects[i] = { ...prev };
    else objects.push({ ...prev });
  }
  return { objects };
}

/** [tool execute] for process 8: add a manually chosen asset. */
export function addAssetToScene(scene: Scene, assetId: string, name: string, position: Vec3 = [0, 0, 0]): Scene {
  return { objects: [...scene.objects, { id: newObjectId(), assetId, name, position, rotationY: 0, scale: 1 }] };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isVec3 = (v: unknown): v is Vec3 => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n));
const isStr = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

// ---------- validation of generative outputs ----------

export function validateAssetLabel(raw: any, assetId: string): AssetLabel | null {
  if (!raw || !isStr(raw.name) || !isStr(raw.category)) return null;
  return {
    assetId,
    name: String(raw.name).slice(0, 60),
    category: String(raw.category).toLowerCase().slice(0, 40),
    description: String(raw.description ?? '').slice(0, 300),
    tags: Array.isArray(raw.tags) ? raw.tags.filter(isStr).slice(0, 12).map((t: string) => t.toLowerCase()) : [],
    colors: Array.isArray(raw.colors) ? raw.colors.filter(isStr).slice(0, 6) : [],
  };
}

export function validateSuggestions(raw: any): Suggestion[] {
  const list = Array.isArray(raw?.suggestions) ? raw.suggestions : [];
  return list
    .filter((s: any) => isStr(s?.title))
    .slice(0, 6)
    .map((s: any, i: number) => ({ id: `s${Date.now().toString(36)}_${i}`, title: String(s.title).slice(0, 80), description: String(s.description ?? '').slice(0, 400) }));
}

/** Keep only well-formed ops whose targets exist in the scene. */
export function validateActionOps(raw: any, objectIds: Set<string>): ActionOp[] {
  const ops = Array.isArray(raw?.ops) ? raw.ops : [];
  const out: ActionOp[] = [];
  for (const o of ops) {
    switch (o?.op) {
      case 'add':
        if (isStr(o.description) && isVec3(o.position))
          out.push({ op: 'add', description: o.description, position: [clamp(o.position[0], -20, 20), 0, clamp(o.position[2], -20, 20)], rotationY: typeof o.rotationY === 'number' ? o.rotationY : 0, scale: typeof o.scale === 'number' ? clamp(o.scale, 0.1, 10) : 1 });
        break;
      case 'move': if (objectIds.has(o.target) && isVec3(o.position)) out.push({ op: 'move', target: o.target, position: [clamp(o.position[0], -20, 20), Math.max(0, o.position[1]), clamp(o.position[2], -20, 20)] }); break;
      case 'rotate': if (objectIds.has(o.target) && typeof o.rotationY === 'number') out.push({ op: 'rotate', target: o.target, rotationY: o.rotationY }); break;
      case 'scale': if (objectIds.has(o.target) && typeof o.scale === 'number') out.push({ op: 'scale', target: o.target, scale: clamp(o.scale, 0.1, 10) }); break;
      case 'recolor': if (objectIds.has(o.target) && /^#[0-9a-fA-F]{6}$/.test(o.color)) out.push({ op: 'recolor', target: o.target, color: o.color }); break;
      case 'remove': if (objectIds.has(o.target)) out.push({ op: 'remove', target: o.target }); break;
    }
  }
  return out;
}

export function validateAssetQuery(raw: any): AssetQuery | null {
  if (!raw || !isStr(raw.description)) return null;
  return { category: String(raw.category ?? '').toLowerCase(), description: raw.description, tags: Array.isArray(raw.tags) ? raw.tags.filter(isStr) : [] };
}

/** Deterministic fallback for matching when model_3 fails: keyword overlap. */
export function keywordMatch(query: AssetQuery, labels: AssetLabel[]): string | null {
  const words = new Set(`${query.category} ${query.description} ${query.tags.join(' ')}`.toLowerCase().split(/\W+/).filter((w) => w.length > 2));
  let best: string | null = null, bestScore = 0;
  for (const l of labels) {
    const text = `${l.name} ${l.category} ${l.description} ${l.tags.join(' ')}`.toLowerCase().split(/\W+/);
    const score = text.filter((w) => words.has(w)).length + (l.category === query.category ? 2 : 0);
    if (score > bestScore) { bestScore = score; best = l.assetId; }
  }
  return best;
}

export const ALL_ASSET_IDS = new Set(ASSETS.map((a) => a.id));
