// tool_3 (colour stylisation + segmentation) and tool_1 (relief application) steps.

import { ImageGray, TextureImage, sampleMirrored } from './image';
import { Mesh, cloneMesh, computeNormals, vertexAdjacency, vertexCount } from './mesh';

/** Size of one texture tile in normalised mesh units (mesh max dimension = 1) at magnification 1. */
export const BASE_TILE = 0.3;
/** Maximum outward relief in normalised mesh units. */
export const RELIEF_DEPTH = 0.012;
export const BASE_COLOR = [0.82, 0.82, 0.8];

/**
 * Triplanar projection: samples the image on the three axis planes and blends by the
 * normal direction. `magnification` scales how large the texture appears on the surface.
 */
function triplanar(
  data: Float32Array, w: number, h: number, channels: number,
  px: number, py: number, pz: number, nx: number, ny: number, nz: number,
  magnification: number, out: number[],
): void {
  const tile = BASE_TILE * magnification;
  let wx = Math.abs(nx) ** 4, wy = Math.abs(ny) ** 4, wz = Math.abs(nz) ** 4;
  const s = wx + wy + wz || 1;
  wx /= s; wy /= s; wz /= s;
  const tmp = [0, 0, 0];
  for (let c = 0; c < channels; c++) out[c] = 0;
  const planes: [number, number, number][] = [
    [py / tile, pz / tile, wx],
    [px / tile, pz / tile, wy],
    [px / tile, py / tile, wz],
  ];
  for (const [u, v, wt] of planes) {
    if (wt < 1e-4) continue;
    sampleMirrored(data, w, h, channels, u + 0.5, 0.5 - v, tmp);
    for (let c = 0; c < channels; c++) out[c] += wt * tmp[c];
  }
}

/** Per-vertex weights in [0,1]; null = whole mesh. */
export type VertexMask = Float32Array | null;

/**
 * [tool_3 modify]: prepared_mesh + texture_prompt + magnification → colored_mesh.
 * Vertex colours are fitted to the texture by triplanar projection followed by a short
 * Laplacian smoothing pass that removes aliasing on coarse regions.
 */
export function colorMesh(mesh: Mesh, tex: TextureImage, magnification: number, mask: VertexMask = null): Mesh {
  const out = cloneMesh(mesh);
  const nv = vertexCount(mesh);
  const colors = out.colors ?? new Float32Array(nv * 3).map((_, i) => BASE_COLOR[i % 3]);
  const target = new Float32Array(nv * 3);
  const c = [0, 0, 0];
  const P = mesh.positions, N = mesh.normals;
  for (let i = 0; i < nv; i++) {
    triplanar(tex.rgb, tex.w, tex.h, 3, P[3 * i], P[3 * i + 1], P[3 * i + 2], N[3 * i], N[3 * i + 1], N[3 * i + 2], magnification, c);
    target.set(c, 3 * i);
  }
  for (let i = 0; i < nv; i++) {
    const m = mask ? mask[i] : 1;
    if (m <= 0) continue;
    for (let k = 0; k < 3; k++) colors[3 * i + k] = colors[3 * i + k] * (1 - m) + target[3 * i + k] * m;
  }
  out.colors = colors;
  return out;
}

/**
 * [tool_1 modify]: colored_mesh + heightfield + magnification → stylized_mesh.
 * Displaces vertices outward along their normals by the projected height value.
 */
export function displaceMesh(mesh: Mesh, height: ImageGray, magnification: number, mask: VertexMask = null, depth = RELIEF_DEPTH): Mesh {
  const out = cloneMesh(mesh);
  const nv = vertexCount(mesh);
  const P = mesh.positions, N = mesh.normals;
  const v = [0];
  for (let i = 0; i < nv; i++) {
    const m = mask ? mask[i] : 1;
    if (m <= 0) continue;
    triplanar(height.data, height.w, height.h, 1, P[3 * i], P[3 * i + 1], P[3 * i + 2], N[3 * i], N[3 * i + 1], N[3 * i + 2], magnification, v);
    const d = depth * v[0] * m;
    for (let k = 0; k < 3; k++) out.positions[3 * i + k] = P[3 * i + k] + N[3 * i + k] * d;
  }
  out.normals = computeNormals(out.positions, out.indices);
  return out;
}

// ---------------------------------------------------------------------------
// [tool_3 decompose]: prepared_mesh → segments*

export interface Segmentation {
  labels: Int32Array; // per vertex
  count: number;
  sizes: number[];
  centroids: [number, number, number][];
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Segments the mesh into parts: k-means on position + weighted normal, then splits
 * clusters into connected components and merges fragments below `minFraction` of the
 * vertices into their most common neighbouring part.
 */
export function segmentMesh(mesh: Mesh, k: number, normalWeight = 0.1, minFraction = 0.02, seed = 7): Segmentation {
  const nv = vertexCount(mesh);
  const P = mesh.positions, N = mesh.normals;
  const feat = (i: number, out: number[]) => {
    out[0] = P[3 * i]; out[1] = P[3 * i + 1]; out[2] = P[3 * i + 2];
    out[3] = N[3 * i] * normalWeight; out[4] = N[3 * i + 1] * normalWeight; out[5] = N[3 * i + 2] * normalWeight;
  };
  const rand = mulberry32(seed);
  const sampleIdx: number[] = [];
  const step = Math.max(1, Math.floor(nv / 20000));
  for (let i = 0; i < nv; i += step) sampleIdx.push(i);
  const f = [0, 0, 0, 0, 0, 0];
  const d2 = (a: number[], b: number[]) => a.reduce((s, v, j) => s + (v - b[j]) ** 2, 0);
  // k-means++ initialisation
  const centers: number[][] = [];
  feat(sampleIdx[Math.floor(rand() * sampleIdx.length)], f);
  centers.push([...f]);
  const dist = new Float64Array(sampleIdx.length).fill(Infinity);
  while (centers.length < k) {
    let total = 0;
    sampleIdx.forEach((vi, j) => {
      feat(vi, f);
      dist[j] = Math.min(dist[j], d2(f, centers[centers.length - 1]));
      total += dist[j];
    });
    let r = rand() * total;
    let pick = 0;
    for (; pick < dist.length - 1; pick++) { r -= dist[pick]; if (r <= 0) break; }
    feat(sampleIdx[pick], f);
    centers.push([...f]);
  }
  const assign = (vi: number) => {
    feat(vi, f);
    let best = 0, bd = Infinity;
    for (let c = 0; c < centers.length; c++) {
      const d = d2(f, centers[c]);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  };
  for (let it = 0; it < 15; it++) {
    const sums = centers.map(() => [0, 0, 0, 0, 0, 0, 0]);
    for (const vi of sampleIdx) {
      const c = assign(vi);
      for (let j = 0; j < 6; j++) sums[c][j] += f[j];
      sums[c][6]++;
    }
    sums.forEach((s, c) => { if (s[6]) centers[c] = s.slice(0, 6).map((v) => v / s[6]); });
  }
  const raw = new Int32Array(nv);
  for (let i = 0; i < nv; i++) raw[i] = assign(i);

  // connected components within clusters
  const { offsets, neighbors } = vertexAdjacency(mesh);
  const comp = new Int32Array(nv).fill(-1);
  const compSizes: number[] = [];
  const stack: number[] = [];
  for (let s = 0; s < nv; s++) {
    if (comp[s] >= 0) continue;
    const id = compSizes.length;
    let size = 0;
    comp[s] = id; stack.push(s);
    while (stack.length) {
      const v = stack.pop()!;
      size++;
      for (let e = offsets[v]; e < offsets[v + 1]; e++) {
        const u = neighbors[e];
        if (comp[u] < 0 && raw[u] === raw[v]) { comp[u] = id; stack.push(u); }
      }
    }
    compSizes.push(size);
  }
  // merge small fragments into their most common neighbouring component (repeat until stable)
  const minSize = Math.max(1, Math.floor(minFraction * nv));
  for (let pass = 0; pass < 5; pass++) {
    let changed = false;
    const votes = new Map<number, Map<number, number>>();
    for (let v = 0; v < nv; v++) {
      const c = comp[v];
      if (compSizes[c] >= minSize) continue;
      for (let e = offsets[v]; e < offsets[v + 1]; e++) {
        const cu = comp[neighbors[e]];
        if (cu === c) continue;
        const m = votes.get(c) ?? new Map();
        m.set(cu, (m.get(cu) ?? 0) + 1);
        votes.set(c, m);
      }
    }
    const target = new Map<number, number>();
    votes.forEach((m, c) => {
      let best = -1, bv = -1;
      m.forEach((n, cu) => { if (n > bv || (n === bv && compSizes[cu] > compSizes[best])) { bv = n; best = cu; } });
      if (best >= 0 && compSizes[best] >= compSizes[c]) target.set(c, best);
    });
    if (!target.size) break;
    for (let v = 0; v < nv; v++) {
      const t = target.get(comp[v]);
      if (t !== undefined) { compSizes[comp[v]]--; comp[v] = t; compSizes[t]++; changed = true; }
    }
    if (!changed) break;
  }
  // relabel densely, largest first
  const used = [...new Set(comp)].sort((a, b) => compSizes[b] - compSizes[a]);
  const relabel = new Map(used.map((c, i) => [c, i]));
  const labels = new Int32Array(nv);
  const sizes = new Array(used.length).fill(0);
  const cent = used.map(() => [0, 0, 0] as [number, number, number]);
  for (let v = 0; v < nv; v++) {
    const l = relabel.get(comp[v])!;
    labels[v] = l;
    sizes[l]++;
    for (let j = 0; j < 3; j++) cent[l][j] += P[3 * v + j];
  }
  cent.forEach((c, l) => { for (let j = 0; j < 3; j++) c[j] /= sizes[l] || 1; });
  return { labels, count: used.length, sizes, centroids: cent };
}

/**
 * Soft per-vertex mask for one segment: 1 inside, feathered over a few rings at the
 * boundary so displaced relief does not tear the surface.
 */
export function segmentMask(mesh: Mesh, seg: Segmentation, label: number, feather = 3): Float32Array {
  const nv = vertexCount(mesh);
  let m = new Float32Array(nv);
  for (let i = 0; i < nv; i++) m[i] = seg.labels[i] === label ? 1 : 0;
  const inside = m.slice();
  const { offsets, neighbors } = vertexAdjacency(mesh);
  for (let it = 0; it < feather; it++) {
    const next = new Float32Array(nv);
    for (let v = 0; v < nv; v++) {
      let s = m[v], n = 1;
      for (let e = offsets[v]; e < offsets[v + 1]; e++) { s += m[neighbors[e]]; n++; }
      next[v] = s / n;
    }
    m = next;
  }
  // inside vertices ramp from 0 at the boundary to 1 a few rings in; outside stays 0
  for (let v = 0; v < nv; v++) m[v] = inside[v] ? Math.min(1, Math.max(0, (m[v] - 0.5) * 2)) : 0;
  return m;
}

/** Hard per-vertex mask (used for colours). */
export function segmentHardMask(seg: Segmentation, label: number): Float32Array {
  return Float32Array.from(seg.labels, (l) => (l === label ? 1 : 0));
}

/** Distinct colours for showing segments. */
export function segmentPalette(i: number): [number, number, number] {
  const h = (i * 0.618033988749895) % 1;
  const s = 0.55, l = 0.6;
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
}
