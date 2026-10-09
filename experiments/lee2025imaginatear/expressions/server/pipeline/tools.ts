// Process 1 deterministic tool steps: tool_1 … tool_6.
import type { CameraPose, Instance3D, Mask2D, PointCloud, SceneEdge, SceneGraph, SceneNode, Vec3 } from "../../shared/types.ts";
import { crop, encodePng, polygonArea, rasterizePolygon, sideBySide, upscale, type Raster } from "./image.ts";
import { DEPTH_GRID_H, DEPTH_GRID_W } from "./models.ts";

// ---------- geometry ----------
export function rotate(q: [number, number, number, number], v: Vec3): Vec3 {
  const [qx, qy, qz, qw] = q;
  const [x, y, z] = v;
  const ix = qw * x + qy * z - qz * y;
  const iy = qw * y + qz * x - qx * z;
  const iz = qw * z + qx * y - qy * x;
  const iw = -qx * x - qy * y - qz * z;
  return [ix * qw + iw * -qx + iy * -qz - iz * -qy, iy * qw + iw * -qy + iz * -qx - ix * -qz, iz * qw + iw * -qz + ix * -qy - iy * -qx];
}
const conj = (q: [number, number, number, number]): [number, number, number, number] => [-q[0], -q[1], -q[2], q[3]];

/** pixel (u,v) with view depth z → world point */
export function backProject(p: CameraPose, u: number, v: number, z: number): Vec3 {
  const c: Vec3 = [((u - p.cx) / p.fx) * z, (-(v - p.cy) / p.fy) * z, -z];
  const w = rotate(p.quaternion, c);
  return [w[0] + p.position[0], w[1] + p.position[1], w[2] + p.position[2]];
}
/** world point → pixel (u,v) + view depth z */
export function project(p: CameraPose, w: Vec3): { u: number; v: number; z: number } {
  const c = rotate(conj(p.quaternion), [w[0] - p.position[0], w[1] - p.position[1], w[2] - p.position[2]]);
  const z = -c[2];
  return { u: (c[0] / z) * p.fx + p.cx, v: (-c[1] / z) * p.fy + p.cy, z };
}

// ---------- tool_1 compose: depth_maps_1 + inferred_depth_1 + camera_poses_1 -> point_cloud_1 + depth_maps_2 ----------
export function tool1Compose(
  frames: Raster[],
  sensorDepth: Float32Array[],
  inferred: number[][][],
  poses: CameraPose[],
): { pointCloud: PointCloud; completedDepth: Float32Array[]; fillStats: { frame: number; scale: number; filled: number }[] } {
  const completedDepth: Float32Array[] = [];
  const fillStats: { frame: number; scale: number; filled: number }[] = [];
  frames.forEach((f, k) => {
    const { width: w, height: h } = f;
    const grid = inferred[k];
    const up = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        // nearest cell for zeros (sky), bilinear otherwise
        const gx = Math.min(DEPTH_GRID_W - 1, Math.max(0, (x / w) * DEPTH_GRID_W - 0.5));
        const gy = Math.min(DEPTH_GRID_H - 1, Math.max(0, (y / h) * DEPTH_GRID_H - 0.5));
        const x0 = Math.floor(gx), y0 = Math.floor(gy), x1 = Math.min(DEPTH_GRID_W - 1, x0 + 1), y1 = Math.min(DEPTH_GRID_H - 1, y0 + 1);
        const a = grid[y0][x0], b = grid[y0][x1], c = grid[y1][x0], d = grid[y1][x1];
        if (!(a > 0 && b > 0 && c > 0 && d > 0)) {
          up[y * w + x] = grid[Math.min(DEPTH_GRID_H - 1, Math.floor((y / h) * DEPTH_GRID_H))][Math.min(DEPTH_GRID_W - 1, Math.floor((x / w) * DEPTH_GRID_W))];
          continue;
        }
        const tx = gx - x0, ty = gy - y0;
        up[y * w + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      }
    // scale-align inferred depth to the sensor (median ratio over pixels where both are valid)
    const ratios: number[] = [];
    const s = sensorDepth[k];
    for (let i = 0; i < s.length; i += 7) if (s[i] > 0 && up[i] > 0) ratios.push(s[i] / up[i]);
    ratios.sort((a, b) => a - b);
    const scale = ratios.length > 20 ? ratios[Math.floor(ratios.length / 2)] : 1;
    const out = new Float32Array(w * h);
    let filled = 0;
    for (let i = 0; i < out.length; i++) {
      if (s[i] > 0) out[i] = s[i];
      else if (up[i] > 0 && up[i] * scale < 40) {
        out[i] = up[i] * scale;
        filled++;
      }
    }
    completedDepth.push(out);
    fillStats.push({ frame: k, scale, filled });
  });

  // back-project + voxel downsample (4 cm)
  const voxel = 0.05;
  const acc = new Map<string, number[]>();
  frames.forEach((f, k) => {
    const d = completedDepth[k];
    for (let y = 0; y < f.height; y += 2)
      for (let x = 0; x < f.width; x += 2) {
        const z = d[y * f.width + x];
        if (!(z > 0) || z > 25) continue;
        const p = backProject(poses[k], x + 0.5, y + 0.5, z);
        const key = `${Math.round(p[0] / voxel)},${Math.round(p[1] / voxel)},${Math.round(p[2] / voxel)}`;
        const i = (y * f.width + x) * 4;
        const a = acc.get(key) ?? [0, 0, 0, 0, 0, 0, 0];
        a[0] += p[0]; a[1] += p[1]; a[2] += p[2];
        a[3] += f.data[i] / 255; a[4] += f.data[i + 1] / 255; a[5] += f.data[i + 2] / 255; a[6]++;
        acc.set(key, a);
      }
  });
  const positions: number[] = [];
  const colors: number[] = [];
  for (const a of acc.values()) {
    positions.push(a[0] / a[6], a[1] / a[6], a[2] / a[6]);
    colors.push(a[3] / a[6], a[4] / a[6], a[5] / a[6]);
  }
  return { pointCloud: { positions, colors }, completedDepth, fillStats };
}

// ---------- tool_2 select: masks_1 -> masks_2 ----------
export function tool2Select(raw: { frame: number; polygon: [number, number][] }[], completedDepth: Float32Array[], w: number, h: number, maxMasks = 40): Mask2D[] {
  const candidates: (Mask2D & { raster: Uint8Array })[] = [];
  raw.forEach((m, i) => {
    const area = polygonArea(m.polygon);
    if (area < 0.0015 || area > 0.6) return;
    const raster = rasterizePolygon(m.polygon, w, h);
    let inside = 0, valid = 0;
    const d = completedDepth[m.frame];
    if (!d) return;
    for (let p = 0; p < raster.length; p++) if (raster[p]) { inside++; if (d[p] > 0) valid++; }
    if (inside < 30 || valid / inside < 0.5) return;
    const xs = m.polygon.map((p) => p[0]);
    const ys = m.polygon.map((p) => p[1]);
    candidates.push({ id: `m${i}`, frame: m.frame, polygon: m.polygon, area, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], raster });
  });
  // per-frame de-duplication (IoU > 0.6 → keep larger)
  candidates.sort((a, b) => b.area - a.area);
  const kept: typeof candidates = [];
  for (const c of candidates) {
    const dup = kept.some((k) => {
      if (k.frame !== c.frame) return false;
      let inter = 0, uni = 0;
      for (let p = 0; p < c.raster.length; p++) { if (c.raster[p] && k.raster[p]) inter++; if (c.raster[p] || k.raster[p]) uni++; }
      return inter / uni > 0.6;
    });
    if (!dup) kept.push(c);
  }
  return kept.slice(0, maxMasks).map(({ raster: _r, ...m }) => m);
}

// ---------- tool_3 extract: masks_2 + rgb_frames_2 -> object_crops_1 + context_crops_1 ----------
export function tool3Extract(masks: Mask2D[], frames: Raster[]): { id: string; objectCrop: Buffer; contextCrop: Buffer; modelImage: Buffer }[] {
  return masks.map((m) => {
    const f = frames[m.frame];
    const [x0, y0, x1, y1] = [m.bbox[0] * f.width, m.bbox[1] * f.height, m.bbox[2] * f.width, m.bbox[3] * f.height];
    const poly = m.polygon.map(([x, y]) => [x * f.width, y * f.height] as [number, number]);
    const mask = rasterizePolygon(m.polygon, f.width, f.height);
    const obj = upscale(crop(f, x0, y0, x1, y1, (x, y) => mask[y * f.width + x] === 1));
    const cw = x1 - x0, ch = y1 - y0;
    const ctx = upscale(crop(f, x0 - cw, y0 - ch, x1 + cw, y1 + ch));
    void poly;
    return { id: m.id, objectCrop: encodePng(obj), contextCrop: encodePng(ctx), modelImage: encodePng(sideBySide(obj, ctx)) };
  });
}

// ---------- tool_4 compose: point_cloud_1 + masks_2 + semantic_labels_1 -> point_cloud_2 ----------
export function tool4Compose(cloud: PointCloud, masks: Mask2D[], poses: CameraPose[], completedDepth: Float32Array[], w: number, h: number): PointCloud {
  const labelNames = [...new Set(masks.map((m) => m.label).filter((l): l is string => !!l))].sort();
  // per-frame label map: smaller masks drawn last so they win
  const maps = poses.map(() => new Int16Array(w * h).fill(-1));
  [...masks].sort((a, b) => b.area - a.area).forEach((m) => {
    if (!m.label) return;
    const li = labelNames.indexOf(m.label);
    const r = rasterizePolygon(m.polygon, w, h);
    for (let p = 0; p < r.length; p++) if (r[p]) maps[m.frame][p] = li;
  });
  const n = cloud.positions.length / 3;
  const labels = new Array<number>(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const pt: Vec3 = [cloud.positions[i * 3], cloud.positions[i * 3 + 1], cloud.positions[i * 3 + 2]];
    const votes = new Map<number, number>();
    let visible = 0;
    poses.forEach((pose, k) => {
      const { u, v, z } = project(pose, pt);
      if (z <= 0.1) return;
      const x = Math.floor(u), y = Math.floor(v);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const dz = completedDepth[k][y * w + x];
      if (!(dz > 0) || Math.abs(dz - z) > 0.08 * z + 0.08) return; // occluded
      visible++;
      const l = maps[k][y * w + x];
      if (l >= 0) votes.set(l, (votes.get(l) ?? 0) + 1);
    });
    let best = -1, bestV = 0;
    for (const [l, c] of votes) if (c > bestV) { best = l; bestV = c; }
    if (best >= 0 && bestV / Math.max(1, visible) >= 0.4 && (bestV >= 2 || visible === 1)) labels[i] = best;
  }
  return { ...cloud, labels, labelNames };
}

// ---------- tool_5 cluster: point_cloud_2 -> masks_3 (3D instances) ----------
export function tool5Cluster(cloud: PointCloud, radius = 0.18, minPoints = 60): { instances: Instance3D[]; pointInstances: number[] } {
  const n = cloud.positions.length / 3;
  const labels = cloud.labels ?? new Array(n).fill(-1);
  const names = cloud.labelNames ?? [];
  const cell = (x: number) => Math.floor(x / radius);
  const grid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    if (labels[i] < 0) continue;
    const k = `${cell(cloud.positions[i * 3])},${cell(cloud.positions[i * 3 + 1])},${cell(cloud.positions[i * 3 + 2])}`;
    (grid.get(k) ?? grid.set(k, []).get(k)!).push(i);
  }
  const inst = new Array<number>(n).fill(-1);
  const instances: Instance3D[] = [];
  const r2 = radius * radius;
  for (let i = 0; i < n; i++) {
    if (labels[i] < 0 || inst[i] !== -1) continue;
    const members: number[] = [];
    const stack = [i];
    inst[i] = -2;
    while (stack.length) {
      const j = stack.pop()!;
      members.push(j);
      const [x, y, z] = [cloud.positions[j * 3], cloud.positions[j * 3 + 1], cloud.positions[j * 3 + 2]];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        for (const q of grid.get(`${cell(x) + dx},${cell(y) + dy},${cell(z) + dz}`) ?? []) {
          if (inst[q] !== -1 || labels[q] !== labels[i]) continue;
          const ex = cloud.positions[q * 3] - x, ey = cloud.positions[q * 3 + 1] - y, ez = cloud.positions[q * 3 + 2] - z;
          if (ex * ex + ey * ey + ez * ez <= r2) { inst[q] = -2; stack.push(q); }
        }
      }
    }
    if (members.length < minPoints) { for (const m of members) inst[m] = -3; continue; }
    const id = instances.length;
    const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity], c: Vec3 = [0, 0, 0];
    for (const m of members) {
      inst[m] = id;
      for (let a = 0; a < 3; a++) {
        const v = cloud.positions[m * 3 + a];
        min[a] = Math.min(min[a], v); max[a] = Math.max(max[a], v); c[a] += v / members.length;
      }
    }
    instances.push({ id, label: names[labels[i]] ?? "object", pointCount: members.length, centroid: c, min, max });
  }
  // merge fragments of the same label whose boxes (grown by 0.3 m) intersect, then drop flat
  // ground-level fragments (mask bleed onto the ground) and tiny leftovers.
  const parent = instances.map((_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k])));
  const g = 0.3;
  for (let a = 0; a < instances.length; a++)
    for (let b = a + 1; b < instances.length; b++) {
      const A = instances[a], B = instances[b];
      if (A.label !== B.label) continue;
      if ([0, 1, 2].every((k) => A.min[k] - g <= B.max[k] && B.min[k] - g <= A.max[k])) parent[find(b)] = find(a);
    }
  const merged = new Map<number, Instance3D>();
  instances.forEach((ins, k) => {
    const r = find(k);
    const m = merged.get(r);
    if (!m) { merged.set(r, { ...ins, centroid: [...ins.centroid] as Vec3, min: [...ins.min] as Vec3, max: [...ins.max] as Vec3 }); return; }
    const n = m.pointCount + ins.pointCount;
    for (let a = 0; a < 3; a++) {
      m.centroid[a] = (m.centroid[a] * m.pointCount + ins.centroid[a] * ins.pointCount) / n;
      m.min[a] = Math.min(m.min[a], ins.min[a]);
      m.max[a] = Math.max(m.max[a], ins.max[a]);
    }
    m.pointCount = n;
  });
  const largest = Math.max(0, ...[...merged.values()].map((m) => m.pointCount));
  const keep = [...merged.entries()].filter(([, m]) => m.max[1] - m.min[1] >= 0.2 && m.pointCount >= Math.max(minPoints * 2, largest * 0.01));
  const remap = new Map<number, number>();
  const out: Instance3D[] = keep.map(([root, m], k) => { remap.set(root, k); return { ...m, id: k }; });
  const pointInstances = inst.map((v) => (v >= 0 && remap.has(find(v)) ? remap.get(find(v))! : -1));
  return { instances: out, pointInstances };
}

// ---------- tool_6 extract: point_cloud_2 + masks_3 -> scene_graph_1 ----------
export function tool6Extract(cloud: PointCloud, instances: Instance3D[]): SceneGraph {
  const n = cloud.positions.length / 3;
  const ys: number[] = [];
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < 3; a++) { const v = cloud.positions[i * 3 + a]; min[a] = Math.min(min[a], v); max[a] = Math.max(max[a], v); }
    if (!cloud.labels || cloud.labels[i] < 0) ys.push(cloud.positions[i * 3 + 1]);
  }
  // ground = most populated 5 cm height bin among unlabelled points
  const bins = new Map<number, number>();
  for (const y of ys) { const k = Math.round(y / 0.05); bins.set(k, (bins.get(k) ?? 0) + 1); }
  let groundY = 0, bestN = -1;
  for (const [k, n] of bins) if (n > bestN) { bestN = n; groundY = k * 0.05; }
  const counts = new Map<string, number>();
  const nodes: SceneNode[] = instances.map((ins) => {
    const c = (counts.get(ins.label) ?? 0) + 1;
    counts.set(ins.label, c);
    return { id: `${ins.label.replace(/\s+/g, "_")}_${c}`, kind: "physical", label: ins.label, centroid: round3(ins.centroid), min: round3(ins.min), max: round3(ins.max) };
  });
  // robust site bounds (2nd–98th percentile) — far inferred-depth points would otherwise inflate them
  const pct = (a: number, q: number) => { const v: number[] = []; for (let i = a; i < cloud.positions.length; i += 3) v.push(cloud.positions[i]); v.sort((x, y) => x - y); return v.length ? v[Math.floor(q * (v.length - 1))] : 0; };
  const rb = { min: round3([pct(0, 0.02), groundY, pct(2, 0.02)]), max: round3([pct(0, 0.98), Math.max(pct(1, 0.98), groundY + 3), pct(2, 0.98)]) };
  void min; void max;
  return { version: 1, groundY: +groundY.toFixed(3), bounds: rb, nodes, edges: computeEdges(nodes) };
}

export function computeEdges(nodes: SceneNode[]): SceneEdge[] {
  const edges: SceneEdge[] = [];
  const vis = nodes.filter((n) => !n.hidden);
  for (const a of vis) {
    const near: { b: SceneNode; d: number }[] = [];
    for (const b of vis) {
      if (a === b) continue;
      const overlapXZ = a.centroid[0] >= b.min[0] - 0.1 && a.centroid[0] <= b.max[0] + 0.1 && a.centroid[2] >= b.min[2] - 0.1 && a.centroid[2] <= b.max[2] + 0.1;
      if (overlapXZ && Math.abs(a.min[1] - b.max[1]) < 0.2 && a.centroid[1] > b.centroid[1]) { edges.push({ from: a.id, to: b.id, relation: "on" }); continue; }
      if (overlapXZ && a.min[1] > b.max[1] + 0.2) { edges.push({ from: a.id, to: b.id, relation: "above" }); continue; }
      const d = Math.hypot(a.centroid[0] - b.centroid[0], a.centroid[2] - b.centroid[2]);
      if (d < 3.5) near.push({ b, d });
    }
    near.sort((x, y) => x.d - y.d).slice(0, 3).forEach(({ b }) => {
      if (!edges.some((e) => e.relation === "near" && e.from === b.id && e.to === a.id)) edges.push({ from: a.id, to: b.id, relation: "near" });
    });
  }
  return edges;
}

export const round3 = (v: Vec3): Vec3 => [+v[0].toFixed(3), +v[1].toFixed(3), +v[2].toFixed(3)];
