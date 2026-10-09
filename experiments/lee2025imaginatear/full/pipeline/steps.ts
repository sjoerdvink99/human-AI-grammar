// Process 1 — Offline scene understanding. One function per transformation, named after the design.
import type { CameraPose, SceneGraph, SceneNode, SceneEdge, Vec3, AABB } from '../shared/types.js';
import { pixelRay, unproject, project } from '../shared/camera.js';
import { callModel } from '../server/model.js';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { cropRgb, writeRgbPng } from './png.js';
import type { RawFrame } from './scan.js';

export interface Frame { index: number; pose: CameraPose; rgb: Uint8Array }
export interface PointCloud { xyz: Float32Array; rgb: Uint8Array; label?: Int16Array; labels?: string[] }
export interface Mask { id: number; indices: number[]; label?: string }

// ---------------------------------------------------------------- [model_1 modify]
/**
 * rgb_frames_1 → rgb_frames_2. Privacy blurring. Stand-in for a learned face/person blurring model:
 * a skin-tone detector finds candidate face pixels; their dilated neighbourhood is box-blurred.
 */
export function blurFrames(frames: RawFrame[]): { frames: Frame[]; blurredPixels: number } {
  let blurredPixels = 0;
  const out = frames.map((f) => {
    const { width: w, height: h } = f.pose;
    const skin = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const r = f.rgb[i * 3], g = f.rgb[i * 3 + 1], b = f.rgb[i * 3 + 2];
      const rg = r / (g + 1), gb = g / (b + 1);
      if (r > 110 && rg > 1.16 && rg < 1.34 && gb > 1.1 && gb < 1.34) skin[i] = 1;
    }
    const R = 4;
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!skin[y * w + x]) continue;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const X = x + dx, Y = y + dy;
        if (X >= 0 && Y >= 0 && X < w && Y < h) mask[Y * w + X] = 1;
      }
    }
    const rgb = f.rgb.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      blurredPixels++;
      for (let c = 0; c < 3; c++) {
        let s = 0, n = 0;
        for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
          const X = x + dx, Y = y + dy;
          if (X >= 0 && Y >= 0 && X < w && Y < h) { s += f.rgb[(Y * w + X) * 3 + c]; n++; }
        }
        rgb[(y * w + x) * 3 + c] = Math.round(s / n);
      }
    }
    return { index: f.index, pose: f.pose, rgb };
  });
  return { frames: out, blurredPixels };
}

// ---------------------------------------------------------------- [model_2 extract]
function isSky(r: number, g: number, b: number) { return b > 220 && b > r + 30; }
function isGroundLike(r: number, g: number, b: number) {
  const sat = Math.max(r, g, b) - Math.min(r, g, b);
  const lum = (r + g + b) / 3;
  return (sat < 22 && lum > 125 && lum < 180) || (g > 125 && g > r + 35 && g > b + 45);
}
/**
 * rgb_frames_2 → inferred_depth_1. Stand-in for a monocular depth network: a geometric prior that
 * puts ground-looking pixels on the ground plane and extends the ground-contact depth up vertical
 * structures (column propagation). Relative depth only; tool_1 aligns its scale to the sensor.
 */
export function inferDepth(frames: Frame[], eyeHeight = 1.5): Float32Array[] {
  return frames.map((f) => {
    const { width: w, height: h } = f.pose;
    const out = new Float32Array(w * h);
    for (let x = 0; x < w; x++) {
      let hold = 0;
      for (let y = h - 1; y >= 0; y--) {
        const k = y * w + x;
        const r = f.rgb[k * 3], g = f.rgb[k * 3 + 1], b = f.rgb[k * 3 + 2];
        if (isSky(r, g, b)) { out[k] = 0; continue; }
        const { dir, zPerT } = pixelRay(f.pose, x + 0.5, y + 0.5);
        if (isGroundLike(r, g, b) && dir[1] < -0.01) {
          hold = (-eyeHeight / dir[1]) * zPerT;
          out[k] = hold;
        } else out[k] = hold;
      }
    }
    return out;
  });
}

// ---------------------------------------------------------------- [tool_1 compose]
/**
 * rgb_frames_2 + depth_maps_1 + inferred_depth_1 + camera_poses_1 → point_cloud_1 + depth_maps_2.
 * Depth fusion: sensor depth where present, scale-aligned inferred depth beyond sensor range.
 * Back-projection into a 10 cm voxel grid; voxels seen in fewer than two frames are dropped.
 */
export function fuseAndReconstruct(frames: Frame[], sensor: Float32Array[], inferred: Float32Array[], voxel = 0.1) {
  const fused: Float32Array[] = [];
  const grid = new Map<string, { s: number[]; c: number[]; n: number; frames: number; last: number }>();
  frames.forEach((f, fi) => {
    const { width: w, height: h } = f.pose;
    const S = sensor[fi], I = inferred[fi];
    const ratios: number[] = [];
    for (let i = 0; i < w * h; i++) if (S[i] > 0 && I[i] > 0) ratios.push(S[i] / I[i]);
    ratios.sort((a, b) => a - b);
    const scale = ratios.length ? ratios[Math.floor(ratios.length / 2)] : 1;
    const D = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const z = S[i] > 0 ? S[i] : I[i] * scale;
      D[i] = z > 0 && z < 22 ? z : 0;
    }
    fused.push(D);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (!(D[k] > 0)) continue;
      const p = unproject(f.pose, x + 0.5, y + 0.5, D[k]);
      if (Math.abs(p[0]) > 13 || Math.abs(p[2]) > 13 || p[1] < -0.2 || p[1] > 9) continue;
      const key = `${Math.floor(p[0] / voxel)},${Math.floor(p[1] / voxel)},${Math.floor(p[2] / voxel)}`;
      let v = grid.get(key);
      if (!v) grid.set(key, (v = { s: [0, 0, 0], c: [0, 0, 0], n: 0, frames: 0, last: -1 }));
      v.s[0] += p[0]; v.s[1] += p[1]; v.s[2] += p[2];
      v.c[0] += f.rgb[k * 3]; v.c[1] += f.rgb[k * 3 + 1]; v.c[2] += f.rgb[k * 3 + 2];
      v.n++;
      if (v.last !== fi) { v.frames++; v.last = fi; }
    }
  });
  const kept = [...grid.values()].filter((v) => v.frames >= 2);
  const xyz = new Float32Array(kept.length * 3), rgb = new Uint8Array(kept.length * 3);
  kept.forEach((v, i) => {
    for (let c = 0; c < 3; c++) { xyz[i * 3 + c] = v.s[c] / v.n; rgb[i * 3 + c] = Math.round(v.c[c] / v.n); }
  });
  return { cloud: { xyz, rgb } as PointCloud, fusedDepth: fused };
}

// ---------------------------------------------------------------- [model_3 extract]
class UF {
  p: Int32Array;
  constructor(n: number) { this.p = new Int32Array(n).map((_, i) => i); }
  find(a: number): number { while (this.p[a] !== a) { this.p[a] = this.p[this.p[a]]; a = this.p[a]; } return a; }
  union(a: number, b: number) { this.p[this.find(a)] = this.find(b); }
}

function cellComponents(cloud: PointCloud, idx: number[], cell: number, colorThr: number): number[][] {
  const cells = new Map<string, number>();
  const members: number[][] = [];
  const keys: [number, number, number][] = [];
  const col: number[][] = [];
  for (const i of idx) {
    const k = [Math.floor(cloud.xyz[i * 3] / cell), Math.floor(cloud.xyz[i * 3 + 1] / cell), Math.floor(cloud.xyz[i * 3 + 2] / cell)] as [number, number, number];
    const ks = k.join(',');
    let c = cells.get(ks);
    if (c === undefined) { c = members.length; cells.set(ks, c); members.push([]); keys.push(k); col.push([0, 0, 0]); }
    members[c].push(i);
    for (let ch = 0; ch < 3; ch++) col[c][ch] += cloud.rgb[i * 3 + ch];
  }
  col.forEach((c, i) => c.forEach((_, ch) => (c[ch] /= members[i].length)));
  const uf = new UF(members.length);
  keys.forEach((k, a) => {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      const b = cells.get(`${k[0] + dx},${k[1] + dy},${k[2] + dz}`);
      if (b === undefined || b === a) continue;
      const d = Math.hypot(col[a][0] - col[b][0], col[a][1] - col[b][1], col[a][2] - col[b][2]);
      if (d < colorThr) uf.union(a, b);
    }
  });
  const comps = new Map<number, number[]>();
  members.forEach((m, c) => { const r = uf.find(c); if (!comps.has(r)) comps.set(r, []); comps.get(r)!.push(...m); });
  return [...comps.values()];
}

/**
 * point_cloud_1 → masks_1. Stand-in for a 3D instance mask proposal network: removes the ground plane,
 * then proposes overlapping instances at two scales (fine, colour-coherent regions and coarse
 * spatially connected regions), as proposal networks do.
 */
export function proposeMasks(cloud: PointCloud): Mask[] {
  const n = cloud.xyz.length / 3;
  const above: number[] = [];
  for (let i = 0; i < n; i++) if (cloud.xyz[i * 3 + 1] > 0.12) above.push(i);
  const fine = cellComponents(cloud, above, 0.15, 55);
  const coarse = cellComponents(cloud, above, 0.3, Infinity);
  return [...fine, ...coarse].filter((m) => m.length >= 8).map((indices, id) => ({ id, indices }));
}

// ---------------------------------------------------------------- [tool_2 select]
/** masks_1 → masks_2: drop small proposals and merge overlapping ones (overlap / smaller > 0.6). */
export function filterMergeMasks(masks: Mask[], minPoints = 25): Mask[] {
  const sorted = masks.filter((m) => m.indices.length >= minPoints).sort((a, b) => b.indices.length - a.indices.length);
  const kept: { set: Set<number> }[] = [];
  for (const m of sorted) {
    let merged = false;
    for (const k of kept) {
      let inter = 0;
      for (const i of m.indices) if (k.set.has(i)) inter++;
      if (inter / Math.min(m.indices.length, k.set.size) > 0.6) { m.indices.forEach((i) => k.set.add(i)); merged = true; break; }
    }
    if (!merged) kept.push({ set: new Set(m.indices) });
  }
  return kept.map((k, id) => ({ id, indices: [...k.set] }));
}

// ---------------------------------------------------------------- [tool_3 extract]
export interface Crops { maskId: number; frame: number; objectPath: string; contextPath: string; size: Vec3; minY: number }
/** point_cloud_1 + masks_2 + rgb_frames_2 + depth_maps_2 → object_crops_1 + context_crops_1. */
export function extractCrops(cloud: PointCloud, masks: Mask[], frames: Frame[], depth: Float32Array[], dir: string): Crops[] {
  return masks.map((m) => {
    const step = Math.max(1, Math.floor(m.indices.length / 500));
    let best = { frame: 0, count: -1, box: [0, 0, 0, 0] };
    frames.forEach((f, fi) => {
      const { width: w, height: h } = f.pose;
      let count = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      for (let j = 0; j < m.indices.length; j += step) {
        const i = m.indices[j];
        const p = project(f.pose, [cloud.xyz[i * 3], cloud.xyz[i * 3 + 1], cloud.xyz[i * 3 + 2]]);
        if (!p) continue;
        const X = Math.floor(p.x), Y = Math.floor(p.y);
        if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const d = depth[fi][Y * w + X];
        if (!(d > 0) || Math.abs(d - p.z) > 0.4) continue;
        count++; x0 = Math.min(x0, X); y0 = Math.min(y0, Y); x1 = Math.max(x1, X); y1 = Math.max(y1, Y);
      }
      // prefer views where the object is visible and not cut by the border
      const border = x0 <= 0 || y0 <= 0 || x1 >= w - 1 || y1 >= h - 1 ? 0.6 : 1;
      if (count * border > best.count) best = { frame: fi, count: count * border, box: [x0, y0, x1, y1] };
    });
    const f = frames[best.frame];
    const { width: w, height: h } = f.pose;
    const [x0, y0, x1, y1] = best.box;
    const obj = cropRgb(f.rgb, w, h, x0 - 3, y0 - 3, x1 + 3, y1 + 3);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const hw = Math.max(30, (x1 - x0) * 1.5), hh = Math.max(24, (y1 - y0) * 1.5);
    const ctx = cropRgb(f.rgb, w, h, cx - hw, cy - hh, cx + hw, cy + hh);
    const objectPath = `${dir}/object_${m.id}.png`, contextPath = `${dir}/context_${m.id}.png`;
    writeRgbPng(objectPath, obj.rgb, obj.w, obj.h, Math.max(1, Math.ceil(160 / Math.max(obj.w, obj.h))));
    writeRgbPng(contextPath, ctx.rgb, ctx.w, ctx.h, Math.max(1, Math.ceil(240 / Math.max(ctx.w, ctx.h))));
    const b = bboxOf(cloud, m.indices);
    return { maskId: m.id, frame: best.frame, objectPath, contextPath, size: b.max.map((v, i) => +(v - b.min[i]).toFixed(2)) as Vec3, minY: b.min[1] };
  });
}

// ---------------------------------------------------------------- [model_4 assign]
const LABEL_SCHEMA = {
  type: 'object',
  properties: {
    label: { type: 'string', description: 'short lowercase noun phrase, 1-3 words' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
  },
  required: ['label', 'confidence'],
  examples: [{ label: 'object', confidence: 0.5 }],
};
/** object_crops_1 + context_crops_1 → semantic_labels_1 (vision-language model). */
export async function labelObjects(crops: Crops[], cacheDir?: string): Promise<{ label: string; confidence: number }[]> {
  return Promise.all(crops.map(async (c) => {
    const key = cacheDir ? createHash('sha1').update(readFileSync(c.objectPath)).update(readFileSync(c.contextPath)).digest('hex') : '';
    if (cacheDir && existsSync(`${cacheDir}/${key}.json`)) return JSON.parse(readFileSync(`${cacheDir}/${key}.json`, 'utf8'));
    try {
      const r = await callModel<{ label: string; confidence: number }>({
        role: 'model_4',
        system: 'You are the vision-language labelling step of an offline 3D scene-understanding pipeline for outdoor AR. You name objects for a scene graph.',
        prompt:
          `Image 1 is a tight crop of one object segmented from a 3D scan of an outdoor public space. ` +
          `Image 2 is a wider crop showing the object in its surroundings (the object is near the centre). ` +
          `The scanned object measures about ${c.size[0]} m wide, ${c.size[1]} m tall, ${c.size[2]} m deep and its lowest point is ${c.minY.toFixed(1)} m above the ground. ` +
          `Name the object as it should appear in a scene graph: a short lowercase noun phrase (1-3 words), e.g. "bench", "tree", "street lamp", "building facade". ` +
          `Return the label and your confidence.`,
        schema: LABEL_SCHEMA,
        images: [c.objectPath, c.contextPath],
        timeoutMs: 90_000,
      });
      const label = String(r.label ?? '').toLowerCase().replace(/[^a-z0-9 \-]/g, '').trim().split(/\s+/).slice(0, 3).join(' ');
      const out = { label: label || 'object', confidence: Number(r.confidence) || 0 };
      if (cacheDir) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(`${cacheDir}/${key}.json`, JSON.stringify(out)); }
      return out;
    } catch (e) {
      console.warn(`[model_4] mask ${c.maskId}: ${(e as Error).message}`);
      return { label: 'object', confidence: 0 };
    }
  }));
}

// ---------------------------------------------------------------- [tool_4 compose]
/** point_cloud_1 + masks_2 + semantic_labels_1 → point_cloud_2 (per-point semantic label). */
export function propagateLabels(cloud: PointCloud, masks: Mask[], labels: string[]): PointCloud {
  const vocab = [...new Set(labels)];
  const label = new Int16Array(cloud.xyz.length / 3).fill(-1);
  masks.forEach((m, i) => { const l = vocab.indexOf(labels[i]); m.indices.forEach((p) => (label[p] = l)); });
  return { ...cloud, label, labels: vocab };
}

// ---------------------------------------------------------------- [tool_5 cluster]
/** point_cloud_2 → masks_3: DBSCAN within each label, separating instances and dropping noise. */
export function dbscanInstances(cloud: PointCloud, eps = 0.7, minPts = 4, minCluster = 12): Mask[] {
  const out: Mask[] = [];
  const L = cloud.labels ?? [];
  for (let l = 0; l < L.length; l++) {
    const idx: number[] = [];
    for (let i = 0; i < cloud.label!.length; i++) if (cloud.label![i] === l) idx.push(i);
    const cells = new Map<string, number[]>();
    const key = (i: number) => [0, 1, 2].map((c) => Math.floor(cloud.xyz[i * 3 + c] / eps));
    for (const i of idx) { const k = key(i).join(','); if (!cells.has(k)) cells.set(k, []); cells.get(k)!.push(i); }
    const neighbours = (i: number) => {
      const k = key(i), res: number[] = [];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++)
        for (const j of cells.get(`${k[0] + dx},${k[1] + dy},${k[2] + dz}`) ?? [])
          if (Math.hypot(cloud.xyz[i * 3] - cloud.xyz[j * 3], cloud.xyz[i * 3 + 1] - cloud.xyz[j * 3 + 1], cloud.xyz[i * 3 + 2] - cloud.xyz[j * 3 + 2]) <= eps) res.push(j);
      return res;
    };
    const assigned = new Map<number, number>();
    let cid = 0;
    for (const i of idx) {
      if (assigned.has(i)) continue;
      const nb = neighbours(i);
      if (nb.length < minPts) continue;
      const members: number[] = [];
      const queue = [i];
      assigned.set(i, cid);
      while (queue.length) {
        const p = queue.pop()!;
        members.push(p);
        const pn = neighbours(p);
        if (pn.length < minPts) continue;
        for (const q of pn) if (!assigned.has(q)) { assigned.set(q, cid); queue.push(q); }
      }
      if (members.length >= minCluster) out.push({ id: out.length, indices: members, label: L[l] });
      cid++;
    }
  }
  return out;
}

// ---------------------------------------------------------------- [tool_6 extract]
function bboxOf(cloud: PointCloud, idx: number[], robust = false): AABB {
  const axes = [0, 1, 2].map((c) => idx.map((i) => cloud.xyz[i * 3 + c]).sort((a, b) => a - b));
  const lo = robust ? 0.02 : 0, hi = robust ? 0.98 : 1;
  const at = (arr: number[], q: number) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(q * (arr.length - 1))))];
  return { min: axes.map((a) => +at(a, lo).toFixed(2)) as Vec3, max: axes.map((a) => +at(a, hi).toFixed(2)) as Vec3 };
}

export function relationsFor(nodes: SceneNode[]): SceneEdge[] {
  const edges: SceneEdge[] = [];
  for (const a of nodes) for (const b of nodes) {
    if (a === b) continue;
    const gapX = Math.max(0, b.bbox.min[0] - a.bbox.max[0], a.bbox.min[0] - b.bbox.max[0]);
    const gapZ = Math.max(0, b.bbox.min[2] - a.bbox.max[2], a.bbox.min[2] - b.bbox.max[2]);
    const gap = Math.hypot(gapX, gapZ);
    if (gap === 0 && Math.abs(a.bbox.min[1] - b.bbox.max[1]) < 0.25 && a.bbox.min[1] > 0.1) { edges.push({ from: a.id, to: b.id, relation: 'on_top_of' }); continue; }
    if (gap > 4) continue;
    if (a.id < b.id && gap < 1.5) edges.push({ from: a.id, to: b.id, relation: 'near' });
    const ca = center(a.bbox), cb = center(b.bbox);
    const dx = ca[0] - cb[0], dz = ca[2] - cb[2];
    const rel = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 'east_of' : 'west_of') : dz > 0 ? 'south_of' : 'north_of';
    edges.push({ from: a.id, to: b.id, relation: rel });
  }
  return edges;
}
export function center(b: AABB): Vec3 { return [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2) as Vec3; }

/** point_cloud_2 + masks_3 → scene_graph_1: labelled objects with 3D bounding boxes and spatial relations. */
export function buildSceneGraph(cloud: PointCloud, instances: Mask[], location: string, bounds: AABB): SceneGraph {
  const counts: Record<string, number> = {};
  const nodes: SceneNode[] = instances.map((m) => {
    const slug = (m.label ?? 'object').replace(/\s+/g, '_');
    counts[slug] = (counts[slug] ?? 0) + 1;
    return { id: `${slug}_${counts[slug]}`, label: m.label ?? 'object', kind: 'real', bbox: bboxOf(cloud, m.indices, true) };
  });
  return { version: 1, location, bounds, nodes, edges: relationsFor(nodes) };
}
