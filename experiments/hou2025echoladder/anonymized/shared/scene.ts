import { ASSET_BY_ID } from "./assets";
import type { AssetMatch, ObjectRecord, ProposalOp, Scene, SceneObject } from "./types";

/** Footprint size of a scene object (asset or placeholder). */
export function footprint(o: SceneObject): { w: number; d: number } {
  if (o.placeholder) return { w: o.placeholder.w, d: o.placeholder.d };
  const a = ASSET_BY_ID[o.assetId];
  return a ? { w: a.w, d: a.d } : { w: 40, d: 40 };
}

/** Axis-aligned extents of a rotated footprint. */
export function extents(o: SceneObject): { hw: number; hd: number } {
  const { w, d } = footprint(o);
  const r = (o.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  return { hw: (w * c + d * s) / 2, hd: (w * s + d * c) / 2 };
}

export function normRot(r: number): number {
  const v = Math.round(r) % 360;
  return v < 0 ? v + 360 : v;
}

/** Keep an object inside the room. */
export function clampToRoom(o: SceneObject, scene: Pick<Scene, "width" | "depth">): SceneObject {
  const { hw, hd } = extents(o);
  return {
    ...o,
    rotation: normRot(o.rotation),
    x: Math.round(Math.min(Math.max(o.x, hw), Math.max(hw, scene.width - hw))),
    y: Math.round(Math.min(Math.max(o.y, hd), Math.max(hd, scene.depth - hd))),
  };
}

/** Ids are never reused within one applyOps call (`floor` = highest id seen in the base scene). */
export function nextObjectId(scene: Scene, floor = 0): string {
  const max = Math.max(floor, 0, ...scene.objects.map((o) => Number(o.id.replace(/^o/, "")) || 0));
  return `o${max + 1}`;
}

const maxId = (scene: Scene) => Math.max(0, ...scene.objects.map((o) => Number(o.id.replace(/^o/, "")) || 0));

export const matchKey = (proposalId: string, ref: string) => `${proposalId}:${ref}`;

/**
 * tool translate / tool execute: apply a proposal's operations to a scene.
 * Added objects use their matched asset (r14) when available, otherwise a placeholder box.
 */
export function applyOps(
  scene: Scene,
  ops: ProposalOp[],
  opts: { proposalId?: string; matches?: Record<string, AssetMatch>; requireAssets?: boolean; mark?: boolean } = {},
): Scene {
  let objects = scene.objects.map((o) => ({ ...o }));
  const work: Scene = { ...scene, objects };
  for (const op of ops) {
    if (op.op === "remove") {
      objects = objects.filter((o) => o.id !== op.id);
      work.objects = objects;
    } else if (op.op === "move") {
      const i = objects.findIndex((o) => o.id === op.id);
      if (i >= 0) objects[i] = clampToRoom({ ...objects[i], x: op.x, y: op.y, rotation: op.rotation, fromProposal: opts.mark }, work);
    } else if (op.op === "add") {
      const m = opts.proposalId && opts.matches ? opts.matches[matchKey(opts.proposalId, op.ref)] : undefined;
      if (opts.requireAssets && !m?.assetId) continue;
      const id = nextObjectId(work, maxId(scene));
      const base: SceneObject = m?.assetId
        ? { id, assetId: m.assetId, x: op.x, y: op.y, rotation: op.rotation }
        : {
            id,
            assetId: `placeholder:${op.ref}`,
            x: op.x,
            y: op.y,
            rotation: op.rotation,
            placeholder: { w: op.w, d: op.d, label: `${op.ref}: ${op.description}`, category: op.category },
          };
      if (opts.mark) base.fromProposal = true;
      objects.push(clampToRoom(base, work));
      work.objects = objects;
    }
  }
  return { ...scene, objects, version: scene.version };
}

/** Rotation → name of the wall the object's back faces (rotation 0 = back toward north wall). */
function nearestWall(o: SceneObject, scene: Scene): { wall: ObjectRecord["nearestWall"]; dist: number } {
  const { hw, hd } = extents(o);
  const c: [ObjectRecord["nearestWall"], number][] = [
    ["north", o.y - hd],
    ["south", scene.depth - (o.y + hd)],
    ["west", o.x - hw],
    ["east", scene.width - (o.x + hw)],
  ];
  c.sort((a, b) => a[1] - b[1]);
  return { wall: c[0][0], dist: Math.round(Math.max(0, c[0][1])) };
}

/** tool extract: r4 → r8 (one record per object). */
export function extractRecords(scene: Scene): ObjectRecord[] {
  return scene.objects.map((o) => {
    const { w, d } = footprint(o);
    const a = ASSET_BY_ID[o.assetId];
    const nw = nearestWall(o, scene);
    const neighbours = scene.objects
      .filter((p) => p.id !== o.id)
      .map((p) => ({ id: p.id, distance: Math.round(Math.hypot(p.x - o.x, p.y - o.y)) }))
      .sort((x, y) => x.distance - y.distance)
      .slice(0, 3);
    return {
      id: o.id,
      name: o.placeholder ? o.placeholder.label : `${a?.category ?? "object"} ${o.assetId} (h ${a?.h ?? "?"}cm)`,
      category: o.placeholder ? o.placeholder.category : a?.category ?? "decor",
      x: Math.round(o.x),
      y: Math.round(o.y),
      w,
      d,
      rotation: normRot(o.rotation),
      nearestWall: nw.wall,
      wallDistance: nw.dist,
      neighbours,
    };
  });
}

/** Overlap check used to report problems to the reviewing model and to place catalog items. Rugs never collide. */
export function overlaps(scene: Scene): { a: string; b: string }[] {
  const solid = scene.objects.filter((o) => (o.placeholder?.category ?? ASSET_BY_ID[o.assetId]?.category) !== "rugs");
  const out: { a: string; b: string }[] = [];
  for (let i = 0; i < solid.length; i++)
    for (let j = i + 1; j < solid.length; j++) {
      const A = solid[i], B = solid[j];
      const ea = extents(A), eb = extents(B);
      if (Math.abs(A.x - B.x) < ea.hw + eb.hw - 2 && Math.abs(A.y - B.y) < ea.hd + eb.hd - 2) out.push({ a: A.id, b: B.id });
    }
  return out;
}

/** tool execute (process 8): place an asset at the first free spot, scanning from the room centre. */
export function placeAsset(scene: Scene, assetId: string): Scene {
  const id = nextObjectId(scene);
  const cx = scene.width / 2, cy = scene.depth / 2;
  const candidates: { x: number; y: number }[] = [];
  for (let r = 0; r <= Math.max(scene.width, scene.depth); r += 20)
    for (let k = 0; k < Math.max(1, Math.round(r / 10)); k++) {
      const t = (k / Math.max(1, Math.round(r / 10))) * Math.PI * 2;
      candidates.push({ x: cx + r * Math.cos(t), y: cy + r * Math.sin(t) });
    }
  const isRug = ASSET_BY_ID[assetId]?.category === "rugs";
  for (const c of candidates) {
    const o = clampToRoom({ id, assetId, x: c.x, y: c.y, rotation: 0 }, scene);
    const next = { ...scene, objects: [...scene.objects, o] };
    if (isRug || !overlaps(next).some((p) => p.a === id || p.b === id)) return { ...next, version: scene.version + 1 };
  }
  return { ...scene, objects: [...scene.objects, clampToRoom({ id, assetId, x: cx, y: cy, rotation: 0 }, scene)], version: scene.version + 1 };
}

export function initialScene(): Scene {
  return {
    width: 520,
    depth: 420,
    version: 1,
    objects: [
      { id: "o1", assetId: "A01", x: 260, y: 60, rotation: 0 },
      { id: "o2", assetId: "A09", x: 260, y: 190, rotation: 0 },
      { id: "o3", assetId: "A15", x: 470, y: 20, rotation: 0 },
      { id: "o4", assetId: "A35", x: 260, y: 400, rotation: 180 },
    ],
  };
}
