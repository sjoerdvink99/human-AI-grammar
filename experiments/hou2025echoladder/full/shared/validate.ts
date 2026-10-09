// Validation of generative outputs (the `~` steps). Pure functions, shared by server and tests.
import { MATERIALS, type Action, type AssetLabel, type AssetQuery, type MaterialKind, type Suggestion, type Vec3 } from './types';

export class ValidationError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, field: string, max = 400): string => {
  if (typeof v !== 'string' || !v.trim()) throw new ValidationError(`${field} must be a non-empty string`);
  return v.trim().slice(0, max);
};
const vec3 = (v: unknown, field: string): Vec3 => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n)))
    throw new ValidationError(`${field} must be an array of 3 numbers`);
  return [v[0], v[1], v[2]];
};
const optVec3 = (v: unknown, field: string) => (v === undefined || v === null ? undefined : vec3(v, field));
const color = (v: unknown, field: string): string | undefined => {
  if (v === undefined || v === null) return undefined;
  if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) throw new ValidationError(`${field} must be #rrggbb`);
  return v.toLowerCase();
};
const material = (v: unknown, field: string): MaterialKind | undefined => {
  if (v === undefined || v === null) return undefined;
  if (!MATERIALS.includes(v as MaterialKind)) throw new ValidationError(`${field} must be one of ${MATERIALS.join(', ')}`);
  return v as MaterialKind;
};
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** asset_labels: name, category and descriptive labels for one 3D model. */
export function validateAssetLabel(raw: unknown, assetId: string): AssetLabel {
  if (!isObj(raw)) throw new ValidationError('label must be an object');
  const labels = raw.labels;
  if (!Array.isArray(labels) || labels.length === 0) throw new ValidationError('labels must be a non-empty array of strings');
  return {
    assetId,
    name: str(raw.name, 'name', 80),
    category: str(raw.category, 'category', 40).toLowerCase(),
    labels: labels.filter((l): l is string => typeof l === 'string' && !!l.trim()).map((l) => l.trim().toLowerCase()).slice(0, 12),
  };
}

/** suggestions: alternative design suggestions answering the request. */
export function validateSuggestions(raw: unknown, min = 2, max = 4): Omit<Suggestion, 'id'>[] {
  const arr = isObj(raw) ? raw.suggestions : raw;
  if (!Array.isArray(arr)) throw new ValidationError('expected {"suggestions": [...]}');
  const out = arr.slice(0, max).map((s, i) => {
    if (!isObj(s)) throw new ValidationError(`suggestions[${i}] must be an object`);
    return { title: str(s.title, `suggestions[${i}].title`, 80), description: str(s.description, `suggestions[${i}].description`, 600) };
  });
  if (out.length < min) throw new ValidationError(`expected at least ${min} suggestions`);
  return out;
}

export interface ActionContext {
  objectIds: Set<string>;
  room: { width: number; depth: number; height: number };
}

/** actions: executable scene-editing operations. Unknown object ids are dropped with a warning; positions are clamped to the room. */
export function validateActions(raw: unknown, ctx: ActionContext): { actions: Action[]; warnings: string[] } {
  const arr = isObj(raw) ? raw.actions : raw;
  if (!Array.isArray(arr)) throw new ValidationError('expected {"actions": [...]}');
  const warnings: string[] = [];
  const hw = ctx.room.width / 2;
  const hd = ctx.room.depth / 2;
  const pos = (p: Vec3): Vec3 => [clamp(p[0], -hw, hw), clamp(p[1], 0, ctx.room.height), clamp(p[2], -hd, hd)];
  const scale = (s: Vec3 | undefined): Vec3 | undefined => (s ? (s.map((x) => clamp(Math.abs(x) || 1, 0.1, 5)) as Vec3) : undefined);
  const actions: Action[] = [];
  const deleted = new Set<string>();
  arr.forEach((a, i) => {
    const f = `actions[${i}]`;
    if (!isObj(a)) throw new ValidationError(`${f} must be an object`);
    if (a.type === 'add') {
      actions.push({
        type: 'add',
        name: str(a.name, `${f}.name`, 60),
        description: str(a.description, `${f}.description`, 300),
        position: pos(vec3(a.position, `${f}.position`)),
        rotation: optVec3(a.rotation, `${f}.rotation`),
        scale: scale(optVec3(a.scale, `${f}.scale`)),
        color: color(a.color, `${f}.color`),
        material: material(a.material, `${f}.material`),
      });
    } else if (a.type === 'modify' || a.type === 'delete') {
      const objectId = str(a.objectId, `${f}.objectId`, 60);
      if (!ctx.objectIds.has(objectId) || deleted.has(objectId)) {
        warnings.push(`${f}: unknown object "${objectId}" — dropped`);
        return;
      }
      if (a.type === 'delete') {
        deleted.add(objectId);
        actions.push({ type: 'delete', objectId });
      } else {
        const m = {
          type: 'modify' as const,
          objectId,
          position: a.position == null ? undefined : pos(vec3(a.position, `${f}.position`)),
          rotation: optVec3(a.rotation, `${f}.rotation`),
          scale: scale(optVec3(a.scale, `${f}.scale`)),
          color: color(a.color, `${f}.color`),
          material: material(a.material, `${f}.material`),
        };
        if (!m.position && !m.rotation && !m.scale && !m.color && !m.material) {
          warnings.push(`${f}: modify without changes — dropped`);
          return;
        }
        actions.push(m);
      }
    } else {
      throw new ValidationError(`${f}.type must be add, modify or delete`);
    }
  });
  if (actions.length === 0) throw new ValidationError('no valid actions');
  return { actions, warnings };
}

/** asset_query: the desired object's category and description — category must be one of the library's categories. */
export function validateAssetQueries(raw: unknown, n: number, categories: string[]): AssetQuery[] {
  const arr = isObj(raw) ? raw.queries : raw;
  if (!Array.isArray(arr) || arr.length !== n) throw new ValidationError(`expected {"queries": [...]} with ${n} items`);
  return arr.map((q, i) => {
    if (!isObj(q)) throw new ValidationError(`queries[${i}] must be an object`);
    const category = str(q.category, `queries[${i}].category`, 40).toLowerCase();
    if (!categories.includes(category)) throw new ValidationError(`queries[${i}].category "${category}" is not one of: ${categories.join(', ')}`);
    return { category, description: str(q.description, `queries[${i}].description`, 300) };
  });
}

/** Extract the first JSON object/array from a model's text reply. */
export function parseJsonReply(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new ValidationError('no JSON found in reply');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  if (end <= start) throw new ValidationError('unterminated JSON in reply');
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch (e) {
    throw new ValidationError(`invalid JSON: ${(e as Error).message}`);
  }
}
