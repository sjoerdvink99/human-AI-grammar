// Every [tool_n op] of the design: deterministic code.
import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';
import { backproject, dist, percentile, project, quatFromYawPitch, rotate, yawOf } from './geom.js';
import { fileUrl, uid } from './store.js';
import type {
  ActionCategory, CameraPose, CommandRecord, DenseDepth, MapPoint, ObjectCrop, ObjectLabel, ObjectMask,
  ObjectNode, ObjectSegment3D, PointMap, QueryImage, RelationEdge, ScanImage, SceneGraph, SceneOp, SparseDepth,
  UserPose, Vec3,
} from './types.js';

export async function readRgb(file: string) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

function sampleGrid(d: DenseDepth, u: number, v: number, w: number, h: number) {
  const gx = Math.min(d.gridW - 1, Math.max(0, (u / w) * d.gridW - 0.5));
  const gy = Math.min(d.gridH - 1, Math.max(0, (v / h) * d.gridH - 0.5));
  const x0 = Math.floor(gx), y0 = Math.floor(gy);
  const x1 = Math.min(d.gridW - 1, x0 + 1), y1 = Math.min(d.gridH - 1, y0 + 1);
  const fx = gx - x0, fy = gy - y0;
  const at = (x: number, y: number) => d.values[y * d.gridW + x];
  return at(x0, y0) * (1 - fx) * (1 - fy) + at(x1, y0) * fx * (1 - fy) + at(x0, y1) * (1 - fx) * fy + at(x1, y1) * fx * fy;
}

// ---------- P1 tool_1 compose: r1_2 + r2_1 + r4_1 + r3_1 → r5_1 + r2_2 ----------
export async function tool1ComposePointMap(
  images: ScanImage[], poses: CameraPose[], dense: DenseDepth[], sparse: SparseDepth[], step = 8,
): Promise<{ r5: PointMap; r2: CameraPose[] }> {
  const points: MapPoint[] = [];
  for (const img of images) {
    const pose = poses.find((p) => p.imageId === img.id)!;
    const d = dense.find((x) => x.imageId === img.id)!;
    const sp = sparse.find((x) => x.imageId === img.id)?.points ?? [];
    const { data, width, height } = await readRgb(img.file);
    // scale/shift fit of the model's relative depth to the sparse metric depth
    let a = 5, b = 0.5;
    if (sp.length >= 3) {
      const xs = sp.map((p) => sampleGrid(d, p.u, p.v, width, height));
      const ys = sp.map((p) => p.z);
      const mx = xs.reduce((s, x) => s + x, 0) / xs.length;
      const my = ys.reduce((s, y) => s + y, 0) / ys.length;
      let cov = 0, vx = 0;
      xs.forEach((x, i) => ((cov += (x - mx) * (ys[i] - my)), (vx += (x - mx) ** 2)));
      a = vx > 1e-6 && cov > 0 ? cov / vx : 0;
      b = my - a * mx;
    }
    const residual = sp.map((p) => ({ u: p.u, v: p.v, r: p.z - (a * sampleGrid(d, p.u, p.v, width, height) + b) }));
    for (let v = step / 2; v < height; v += step) {
      for (let u = step / 2; u < width; u += step) {
        let z = a * sampleGrid(d, u, v, width, height) + b;
        if (residual.length) {
          // inverse-distance weighted correction from the 4 nearest sparse samples
          const near = residual.map((r) => ({ r: r.r, d2: (r.u - u) ** 2 + (r.v - v) ** 2 })).sort((x, y) => x.d2 - y.d2).slice(0, 4);
          let ws = 0, acc = 0;
          for (const n of near) { const w = 1 / (n.d2 + 1); ws += w; acc += w * n.r; }
          z += acc / ws;
        }
        if (!(z > 0.1 && z < 30)) continue;
        const i = (Math.floor(v) * width + Math.floor(u)) * 3;
        points.push({ p: backproject(pose, u, v, z), c: [data[i], data[i + 1], data[i + 2]], imageId: img.id, u, v, z });
      }
    }
  }
  // r2_2: refine poses by aligning the estimated floor to y = 0
  const floorY = percentile(points.map((p) => p.p[1]), 0.03);
  for (const p of points) p.p = [p.p[0], p.p[1] - floorY, p.p[2]];
  const r2 = poses.map((p) => ({ ...p, position: [p.position[0], p.position[1] - floorY, p.position[2]] as Vec3, version: 2 as const }));
  return { r5: { version: 1, points }, r2 };
}

// ---------- P1 tool_2 select: r6_1 → r6_2 ----------
const STRUCTURAL = /\b(wall|floor|ceiling|window|rug|carpet|door|room|baseboard)\b/i;
function iou(a: number[], b: number[]) {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return ua > 0 ? inter / ua : 0;
}
export function tool2FilterMasks(masks: ObjectMask[]): ObjectMask[] {
  const kept: ObjectMask[] = [];
  const valid = masks
    .map((m) => {
      const [x0, y0, x1, y1] = m.bbox.map((v) => Math.min(1, Math.max(0, v)));
      return { ...m, bbox: [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)] as ObjectMask['bbox'] };
    })
    .filter((m) => {
      const area = (m.bbox[2] - m.bbox[0]) * (m.bbox[3] - m.bbox[1]);
      return m.confidence >= 0.35 && area > 0.002 && area < 0.7 && !STRUCTURAL.test(m.hint);
    })
    .sort((a, b) => b.confidence - a.confidence);
  for (const m of valid) if (!kept.some((k) => k.imageId === m.imageId && iou(k.bbox, m.bbox) > 0.6)) kept.push(m);
  return kept;
}

// ---------- P1 tool_3 extract: r6_2 + r1_2 → r7 (tight crops) + r8 (context crops) ----------
export async function tool3ExtractCrops(masks: ObjectMask[], images: ScanImage[], dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  const r7: ObjectCrop[] = [];
  const r8: ObjectCrop[] = [];
  for (const m of masks) {
    const img = images.find((i) => i.id === m.imageId)!;
    const W = img.width, H = img.height;
    const box = { left: Math.floor(m.bbox[0] * W), top: Math.floor(m.bbox[1] * H), width: 0, height: 0 };
    box.width = Math.max(8, Math.min(W - box.left, Math.ceil((m.bbox[2] - m.bbox[0]) * W)));
    box.height = Math.max(8, Math.min(H - box.top, Math.ceil((m.bbox[3] - m.bbox[1]) * H)));
    const tight = path.join(dir, `${m.maskId}_r7.png`);
    await sharp(img.file).extract(box).toFile(tight);
    r7.push({ maskId: m.maskId, file: tight, url: fileUrl(tight) });
    const mx = Math.round(box.width * 0.4), my = Math.round(box.height * 0.4);
    const ctx = {
      left: Math.max(0, box.left - mx), top: Math.max(0, box.top - my),
      width: 0, height: 0,
    };
    ctx.width = Math.min(W, box.left + box.width + mx) - ctx.left;
    ctx.height = Math.min(H, box.top + box.height + my) - ctx.top;
    const outline = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${box.left}" y="${box.top}" width="${box.width}" height="${box.height}" fill="none" stroke="red" stroke-width="3"/></svg>`,
    );
    const context = path.join(dir, `${m.maskId}_r8.png`);
    const outlined = await sharp(img.file).composite([{ input: outline }]).png().toBuffer();
    await sharp(outlined).extract(ctx).toFile(context);
    r8.push({ maskId: m.maskId, file: context, url: fileUrl(context) });
  }
  return { r7, r8 };
}

// ---------- P1 tool_4 compose: r5_1 + r6_2 + r9 → r5_2 (labeled point map) ----------
export function tool4LabelPoints(r5: PointMap, masks: ObjectMask[], labels: ObjectLabel[], images: ScanImage[]): PointMap {
  const points = r5.points.map((p) => ({ ...p }));
  const byImage = new Map<string, MapPoint[]>();
  for (const p of points) (byImage.get(p.imageId) ?? byImage.set(p.imageId, []).get(p.imageId)!).push(p);
  const area = (m: ObjectMask) => (m.bbox[2] - m.bbox[0]) * (m.bbox[3] - m.bbox[1]);
  // smaller masks win where boxes overlap
  for (const m of [...masks].sort((a, b) => area(b) - area(a))) {
    const lab = labels.find((l) => l.maskId === m.maskId);
    if (!lab) continue;
    const img = images.find((i) => i.id === m.imageId)!;
    const [x0, y0, x1, y1] = [m.bbox[0] * img.width, m.bbox[1] * img.height, m.bbox[2] * img.width, m.bbox[3] * img.height];
    const inside = (byImage.get(m.imageId) ?? []).filter((p) => p.u >= x0 && p.u <= x1 && p.v >= y0 && p.v <= y1);
    if (!inside.length) continue;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 4, hh = (y1 - y0) / 4;
    const core = inside.filter((p) => Math.abs(p.u - cx) <= hw && Math.abs(p.v - cy) <= hh);
    const med = percentile((core.length ? core : inside).map((p) => p.z), 0.4);
    const tol = Math.max(0.5, 0.2 * med);
    for (const p of inside) if (Math.abs(p.z - med) < tol) { p.maskId = m.maskId; p.label = lab.label; }
  }
  return { version: 2, points };
}

// ---------- P1 tool_5 cluster: r5_2 → r6_3 (3D object instances) ----------
export function tool5ClusterInstances(r5: PointMap, labels: ObjectLabel[], radius = 0.8): ObjectSegment3D[] {
  const byMask = new Map<string, number[]>();
  r5.points.forEach((p, i) => p.maskId && (byMask.get(p.maskId) ?? byMask.set(p.maskId, []).get(p.maskId)!).push(i));
  const maskInfo = [...byMask.entries()]
    .filter(([, idx]) => idx.length >= 3)
    .map(([maskId, idx]) => {
      const pts = idx.map((i) => r5.points[i].p);
      const c: Vec3 = [0, 1, 2].map((k) => percentile(pts.map((p) => p[k]), 0.5)) as Vec3;
      return { maskId, idx, c, label: labels.find((l) => l.maskId === maskId)!.label };
    });
  const parent = maskInfo.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < maskInfo.length; i++)
    for (let j = i + 1; j < maskInfo.length; j++)
      if (maskInfo[i].label === maskInfo[j].label && dist(maskInfo[i].c, maskInfo[j].c) < radius) parent[find(i)] = find(j);
  const groups = new Map<number, typeof maskInfo>();
  maskInfo.forEach((m, i) => (groups.get(find(i)) ?? groups.set(find(i), []).get(find(i))!).push(m));
  const out: ObjectSegment3D[] = [];
  for (const g of groups.values()) {
    const idx = g.flatMap((m) => m.idx);
    const pts = idx.map((i) => r5.points[i]);
    const lo = (k: number) => percentile(pts.map((p) => p.p[k]), 0.05);
    const hi = (k: number) => percentile(pts.map((p) => p.p[k]), 0.95);
    const min: Vec3 = [lo(0), Math.max(0, lo(1)), lo(2)];
    const max: Vec3 = [hi(0), hi(1), hi(2)];
    const inBox = idx.filter((i) => r5.points[i].p.every((v, k) => v >= min[k] - 0.05 && v <= max[k] + 0.05));
    const color = [0, 1, 2].map((k) => Math.round(inBox.reduce((s, i) => s + r5.points[i].c[k], 0) / Math.max(1, inBox.length))) as [number, number, number];
    const descr = labels.find((l) => l.maskId === g[0].maskId)?.description ?? '';
    out.push({
      id: '', label: g[0].label, description: descr, maskIds: g.map((m) => m.maskId), pointIdx: inBox,
      min, max, centroid: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], color,
    });
  }
  // second pass: instances with different (synonymous) labels that occupy the same space are one object;
  // the instance with more points keeps its label
  const vol = (a: Vec3, b: Vec3) => Math.max(0, b[0] - a[0]) * Math.max(0, b[1] - a[1]) * Math.max(0, b[2] - a[2]);
  for (let merged = true; merged; ) {
    merged = false;
    outer: for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        const inter = vol(a.min.map((v, k) => Math.max(v, b.min[k])) as Vec3, a.max.map((v, k) => Math.min(v, b.max[k])) as Vec3);
        if (inter / Math.max(1e-6, Math.min(vol(a.min, a.max), vol(b.min, b.max))) < 0.5) continue;
        const [keep, drop] = a.pointIdx.length >= b.pointIdx.length ? [a, b] : [b, a];
        keep.maskIds.push(...drop.maskIds);
        keep.pointIdx = [...new Set([...keep.pointIdx, ...drop.pointIdx])];
        keep.min = keep.min.map((v, k) => Math.min(v, drop.min[k])) as Vec3;
        keep.max = keep.max.map((v, k) => Math.max(v, drop.max[k])) as Vec3;
        keep.centroid = keep.min.map((v, k) => (v + keep.max[k]) / 2) as Vec3;
        out.splice(out.indexOf(drop), 1);
        merged = true;
        break outer;
      }
  }
  // stable readable ids: label_n
  const counts: Record<string, number> = {};
  for (const s of out.sort((a, b) => a.label.localeCompare(b.label))) {
    counts[s.label] = (counts[s.label] ?? 0) + 1;
    s.id = `${s.label.replace(/\s+/g, '_')}_${counts[s.label]}`;
  }
  return out;
}

const toHex = (c: number[]) => '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

function subsample<T>(arr: T[], n: number): T[] {
  if (arr.length <= n) return arr;
  const stepv = arr.length / n;
  return Array.from({ length: n }, (_, i) => arr[Math.floor(i * stepv)]);
}

// ---------- P1 tool_6 extract: r5_2 + r6_3 → r10_1 (scene graph) ----------
export function tool6ExtractSceneGraph(r5: PointMap, r6: ObjectSegment3D[], poses: CameraPose[]): SceneGraph {
  const used = new Set<number>();
  const objects: ObjectNode[] = r6.map((s) => {
    s.pointIdx.forEach((i) => used.add(i));
    const position: Vec3 = [s.centroid[0], s.min[1] < 0.15 ? 0 : s.min[1], s.centroid[2]];
    return {
      id: s.id, label: s.label, description: s.description, source: 'scan',
      position, size: [Math.max(0.1, s.max[0] - s.min[0]), Math.max(0.1, s.max[1] - position[1]), Math.max(0.1, s.max[2] - s.min[2])],
      yawDeg: 0, scale: 1, color: toHex(s.color),
      points: subsample(s.pointIdx, 500).map((i) => {
        const p = r5.points[i];
        return { p: [p.p[0] - position[0], p.p[1] - position[1], p.p[2] - position[2]] as Vec3, c: p.c };
      }),
    };
  });
  const all = r5.points.map((p) => p.p);
  const room = {
    min: [percentile(all.map((p) => p[0]), 0.01), 0, percentile(all.map((p) => p[2]), 0.01)] as Vec3,
    max: [percentile(all.map((p) => p[0]), 0.99), Math.max(2.2, percentile(all.map((p) => p[1]), 0.99)), percentile(all.map((p) => p[2]), 0.99)] as Vec3,
  };
  const structure = subsample(r5.points.filter((_, i) => !used.has(i)), 6000).map((p) => ({ p: p.p, c: p.c }));
  const g: SceneGraph = { version: 1, room, structure, objects, views: poses.map((p) => ({ id: p.imageId, pose: p })), edges: [] };
  g.edges = computeEdges(g.objects);
  return g;
}

function footprint(o: ObjectNode) {
  const w = o.size[0] * o.scale, d = o.size[2] * o.scale, a = (o.yawDeg * Math.PI) / 180;
  const ex = (Math.abs(w * Math.cos(a)) + Math.abs(d * Math.sin(a))) / 2;
  const ez = (Math.abs(w * Math.sin(a)) + Math.abs(d * Math.cos(a))) / 2;
  return { x0: o.position[0] - ex, x1: o.position[0] + ex, z0: o.position[2] - ez, z1: o.position[2] + ez };
}
const top = (o: ObjectNode) => o.position[1] + o.size[1] * o.scale;

export function computeEdges(objects: ObjectNode[]): RelationEdge[] {
  const edges: RelationEdge[] = [];
  const vis = objects.filter((o) => !o.hidden);
  for (const a of vis)
    for (const b of vis) {
      if (a === b) continue;
      const fa = footprint(a), fb = footprint(b);
      const overlap = a.position[0] >= fb.x0 && a.position[0] <= fb.x1 && a.position[2] >= fb.z0 && a.position[2] <= fb.z1;
      if (overlap && Math.abs(a.position[1] - top(b)) < 0.2) edges.push({ from: a.id, to: b.id, relation: 'on' });
      else if (overlap && a.position[1] > top(b)) edges.push({ from: a.id, to: b.id, relation: 'above' });
      else if (a.id < b.id) {
        const gap = Math.hypot(Math.max(0, fa.x0 - fb.x1, fb.x0 - fa.x1), Math.max(0, fa.z0 - fb.z1, fb.z0 - fa.z1));
        if (gap < 0.35) edges.push({ from: a.id, to: b.id, relation: 'next_to' });
        else if (gap < 0.8) edges.push({ from: a.id, to: b.id, relation: 'near' });
      }
    }
  return edges;
}

// ---------- P2 tool_7 match: r10_1 + r11* → r12 (user pose) ----------
const DW = 32, DH = 24;
async function imageDescriptor(file: string) {
  const { data } = await sharp(file).removeAlpha().resize(DW, DH, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
  return normalize(Array.from(data));
}
function normalize(v: (number | null)[]) {
  const vals = v.filter((x): x is number => x !== null);
  const m = vals.reduce((s, x) => s + x, 0) / Math.max(1, vals.length);
  const sd = Math.sqrt(vals.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, vals.length)) || 1;
  return v.map((x) => (x === null ? null : (x - m) / sd));
}
export function worldPoints(g: SceneGraph) {
  const pts = [...g.structure];
  for (const o of g.objects) {
    if (o.hidden || !o.points) continue;
    const a = (o.yawDeg * Math.PI) / 180;
    for (const p of o.points) {
      const x = p.p[0] * o.scale, z = p.p[2] * o.scale;
      pts.push({ p: [o.position[0] + x * Math.cos(a) + z * Math.sin(a), o.position[1] + p.p[1] * o.scale, o.position[2] - x * Math.sin(a) + z * Math.cos(a)], c: p.c });
    }
  }
  return pts;
}
function renderDescriptor(pts: ReturnType<typeof worldPoints>, pose: CameraPose) {
  const zb = new Float32Array(DW * DH).fill(Infinity);
  const col: (number | null)[] = new Array(DW * DH * 3).fill(null);
  const small = { ...pose, width: DW, height: DH };
  for (const pt of pts) {
    const { u, v, z } = project(small, pt.p);
    if (z <= 0.05) continue;
    const x = Math.floor(u), y = Math.floor(v);
    if (x < 0 || y < 0 || x >= DW || y >= DH) continue;
    const k = y * DW + x;
    if (z < zb[k]) { zb[k] = z; col[k * 3] = pt.c[0]; col[k * 3 + 1] = pt.c[1]; col[k * 3 + 2] = pt.c[2]; }
  }
  return normalize(col);
}
function score(a: (number | null)[], b: (number | null)[]) {
  let s = 0, n = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== null && b[i] !== null) { s += (a[i]! - b[i]!) ** 2; n++; }
  const coverage = n / a.length;
  return n ? s / n + (1 - coverage) * 2 : Infinity;
}
export async function tool7Localize(g: SceneGraph, queries: QueryImage[]): Promise<UserPose> {
  const descs = await Promise.all(queries.map((q) => imageDescriptor(q.file)));
  const pts = worldPoints(g);
  const ref = g.views[0].pose;
  const camH = percentile(g.views.map((v) => v.pose.position[1]), 0.5);
  const pitch = percentile(g.views.map((v) => (Math.asin(Math.max(-1, Math.min(1, rotate(v.pose.quaternion, [0, 0, -1])[1]))) * 180) / Math.PI), 0.5);
  const evalPose = (x: number, z: number, yaw: number) => {
    const pose: CameraPose = { ...ref, position: [x, camH, z], quaternion: quatFromYawPitch(yaw, pitch) };
    const r = renderDescriptor(pts, pose);
    return descs.reduce((s, d) => s + score(d, r), 0) / descs.length;
  };
  let best = { x: 0, z: 0, yaw: 0, s: Infinity };
  const { min, max } = g.room;
  const cands: [number, number, number][] = g.views.map((v) => [v.pose.position[0], v.pose.position[2], yawOf(v.pose.quaternion)]);
  for (let x = min[0] + 0.3; x <= max[0] - 0.3; x += 0.5)
    for (let z = min[2] + 0.3; z <= max[2] - 0.3; z += 0.5)
      for (let yaw = -180; yaw < 180; yaw += 15) cands.push([x, z, yaw]);
  for (const [x, z, yaw] of cands) {
    const s = evalPose(x, z, yaw);
    if (s < best.s) best = { x, z, yaw, s };
  }
  for (const [dp, dy] of [[0.25, 7.5], [0.12, 4], [0.06, 2]])
    for (const ox of [-dp, 0, dp]) for (const oz of [-dp, 0, dp]) for (const oy of [-dy, 0, dy]) {
      const s = evalPose(best.x + ox, best.z + oz, best.yaw + oy);
      if (s < best.s) best = { x: best.x + ox, z: best.z + oz, yaw: best.yaw + oy, s };
    }
  const nearest = g.views.reduce((a, v) => (Math.hypot(v.pose.position[0] - best.x, v.pose.position[2] - best.z) < Math.hypot(a.pose.position[0] - best.x, a.pose.position[2] - best.z) ? v : a));
  const yawN = ((best.yaw + 540) % 360) - 180;
  return { position: [best.x, camH, best.z], yawDeg: yawN, fovY: ref.fovY, matchScore: Math.max(0, 1 - best.s / 2), matchedViewId: nearest.id };
}

// ---------- P7 tool_8 execute: r10 + r12 → r19* (objects in view and reach) ----------
export function tool8ObjectsInReach(g: SceneGraph, pose: UserPose, maxDist = 6): ObjectNode[] {
  const aspect = (g.views[0]?.pose.width ?? 4) / (g.views[0]?.pose.height ?? 3);
  const hfov = (2 * Math.atan(Math.tan((pose.fovY * Math.PI) / 360) * aspect) * 180) / Math.PI;
  return g.objects
    .filter((o) => !o.hidden)
    .map((o) => {
      const dx = o.position[0] - pose.position[0], dz = o.position[2] - pose.position[2];
      const ang = (Math.atan2(-dx, -dz) * 180) / Math.PI;
      const rel = ((ang - pose.yawDeg + 540) % 360) - 180;
      return { o, d: Math.hypot(dx, dz), rel };
    })
    .filter((x) => x.d < maxDist && Math.abs(x.rel) <= hfov / 2 + 15)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.o);
}

// ---------- P10 tool_8 match: r10 + r40 → r41 (the existing object the command refers to) ----------
export function tool8MatchObject(g: SceneGraph, record: CommandRecord): ObjectNode {
  const byId = record.targetObjectIds.map((id) => g.objects.find((o) => o.id === id)).find(Boolean);
  if (byId) return byId;
  const words = record.objectDescription.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  const scored = g.objects
    .filter((o) => !o.hidden)
    .map((o) => ({ o, s: words.filter((w) => `${o.label} ${o.description}`.toLowerCase().includes(w)).length + (words.includes(o.label) ? 2 : 0) }))
    .sort((a, b) => b.s - a.s);
  if (!scored.length || scored[0].s === 0) throw new Error(`No object in the scene matches "${record.objectDescription}"`);
  return scored[0].o;
}

// ---------- P8/P9 tool_9 extract: r25 → r26 (object description) ----------
export function tool9ExtractDescription(record: CommandRecord): string {
  return record.objectDescription.trim() || record.transcript;
}

// ---------- tool_9 execute: r10_n + op → r10_n+1 (+ r22 render in the client) ----------
/** Top of the largest-enough surface under (x, z); only surfaces with at least half the moved object's footprint count. */
function supportHeight(g: SceneGraph, x: number, z: number, exclude?: string) {
  const self = g.objects.find((o) => o.id === exclude);
  const selfArea = self ? self.size[0] * self.size[2] * self.scale ** 2 : 0;
  let h = 0;
  for (const o of g.objects) {
    if (o.id === exclude || o.hidden) continue;
    const f = footprint(o);
    const area = (f.x1 - f.x0) * (f.z1 - f.z0);
    if (x >= f.x0 && x <= f.x1 && z >= f.z0 && z <= f.z1 && o.size[1] * o.scale < 1.3 && area >= selfArea * 0.5) h = Math.max(h, top(o));
  }
  return h;
}

export function tool9Execute(g0: SceneGraph, op: SceneOp): SceneGraph {
  const g: SceneGraph = structuredClone(g0);
  const find = (id: string) => {
    const o = g.objects.find((x) => x.id === id);
    if (!o) throw new Error(`Unknown object ${id}`);
    return o;
  };
  switch (op.kind) {
    case 'add': {
      const base = op.label.toLowerCase().replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'object';
      const n = g.objects.filter((o) => o.id.startsWith(base + '_')).length + 1;
      g.objects.push({
        id: `${base}_${n}${g.objects.some((o) => o.id === `${base}_${n}`) ? uid('_') : ''}`,
        label: op.label, description: op.description, source: 'generated',
        position: [op.placement.position[0], op.placement.elevation, op.placement.position[1]],
        size: op.asset.dimensions, yawDeg: op.placement.yawDeg, scale: op.placement.scale,
        color: op.asset.parts[0]?.color ?? '#999999', asset: op.asset,
      });
      break;
    }
    case 'move': {
      const o = find(op.objectId);
      const p = op.placement;
      const elev = p.elevation ?? supportHeight(g, p.position[0], p.position[1], o.id);
      o.position = [p.position[0], elev, p.position[1]];
      o.yawDeg = p.yawDeg;
      if ('scale' in p && typeof p.scale === 'number') o.scale = p.scale;
      break;
    }
    case 'edit': {
      const o = find(op.edit.objectId);
      const e = op.edit;
      o.position = [o.position[0] + e.translate[0], Math.max(0, o.position[1] + e.translate[1]), o.position[2] + e.translate[2]];
      o.yawDeg += e.rotateDeg;
      o.scale = Math.min(5, Math.max(0.1, o.scale * e.scaleFactor));
      if (e.color) o.color = e.color;
      break;
    }
    case 'properties': {
      const o = find(op.objectId);
      const p = op.props;
      o.position = [p.position[0], Math.max(0, p.elevation), p.position[1]];
      o.yawDeg = p.yawDeg;
      o.scale = Math.min(5, Math.max(0.1, p.scale));
      if (/^#[0-9a-fA-F]{6}$/.test(p.color)) o.color = p.color;
      break;
    }
    case 'action':
      applyAction(g, find(op.objectId), op.action);
      break;
  }
  g.version = g0.version + 1;
  g.edges = computeEdges(g.objects);
  return g;
}

function applyAction(g: SceneGraph, o: ObjectNode, action: ActionCategory) {
  switch (action) {
    case 'remove':
      g.objects = g.objects.filter((x) => x.id !== o.id);
      break;
    case 'duplicate': {
      const copy = structuredClone(o);
      const base = o.id.replace(/_[^_]+$/, '');
      let n = 2;
      while (g.objects.some((x) => x.id === `${base}_${n}`)) n++;
      copy.id = `${base}_${n}`;
      copy.position = [o.position[0] + o.size[0] * o.scale + 0.1, o.position[1], o.position[2]];
      g.objects.push(copy);
      break;
    }
    case 'rotate90':
      o.yawDeg = (o.yawDeg + 90) % 360;
      break;
    case 'drop_to_floor':
      o.position = [o.position[0], supportHeight(g, o.position[0], o.position[2], o.id), o.position[2]];
      break;
  }
}
