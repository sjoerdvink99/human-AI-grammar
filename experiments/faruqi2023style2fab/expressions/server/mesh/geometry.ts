// Core indexed-mesh utilities.

export interface Mesh {
  positions: Float64Array; // 3 per vertex
  indices: Uint32Array; // 3 per face
}

export const vertexCount = (m: Mesh) => m.positions.length / 3;
export const faceCount = (m: Mesh) => m.indices.length / 3;

export function bbox(positions: ArrayLike<number>) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min[k]) min[k] = v;
      if (v > max[k]) max[k] = v;
    }
  }
  const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  return { min, max, diag };
}

/** Merge coincident vertices of a triangle soup (or an indexed mesh) and drop degenerate faces. */
export function weld(positions: ArrayLike<number>, indices?: ArrayLike<number>, tolerance = 1e-6): Mesh & { faceMap: number[] } {
  const { diag } = bbox(positions);
  const q = 1 / Math.max(diag * tolerance, 1e-12);
  const map = new Map<string, number>();
  const remap = new Int32Array(positions.length / 3);
  const out: number[] = [];
  for (let v = 0; v < positions.length / 3; v++) {
    const x = positions[3 * v], y = positions[3 * v + 1], z = positions[3 * v + 2];
    const key = `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = out.length / 3;
      map.set(key, id);
      out.push(x, y, z);
    }
    remap[v] = id;
  }
  const idx: number[] = [];
  const faceMap: number[] = [];
  const nf = indices ? indices.length / 3 : positions.length / 9;
  const seen = new Set<string>();
  for (let f = 0; f < nf; f++) {
    const a = remap[indices ? indices[3 * f] : 3 * f];
    const b = remap[indices ? indices[3 * f + 1] : 3 * f + 1];
    const c = remap[indices ? indices[3 * f + 2] : 3 * f + 2];
    if (a === b || b === c || a === c) continue;
    const key = [a, b, c].sort((s, t) => s - t).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    idx.push(a, b, c);
    faceMap.push(f);
  }
  return { positions: Float64Array.from(out), indices: Uint32Array.from(idx), faceMap };
}

export function faceGeometry(m: Mesh) {
  const nf = faceCount(m);
  const normals = new Float64Array(nf * 3);
  const centroids = new Float64Array(nf * 3);
  const areas = new Float64Array(nf);
  const p = m.positions;
  for (let f = 0; f < nf; f++) {
    const a = 3 * m.indices[3 * f], b = 3 * m.indices[3 * f + 1], c = 3 * m.indices[3 * f + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    areas[f] = len / 2;
    if (len > 0) {
      normals[3 * f] = nx / len;
      normals[3 * f + 1] = ny / len;
      normals[3 * f + 2] = nz / len;
    }
    for (let k = 0; k < 3; k++) centroids[3 * f + k] = (p[a + k] + p[b + k] + p[c + k]) / 3;
  }
  return { normals, centroids, areas };
}

export function vertexNormals(m: Mesh, faceNormals: Float64Array, areas: Float64Array) {
  const n = new Float64Array(m.positions.length);
  for (let f = 0; f < faceCount(m); f++) {
    for (let j = 0; j < 3; j++) {
      const v = m.indices[3 * f + j];
      for (let k = 0; k < 3; k++) n[3 * v + k] += faceNormals[3 * f + k] * areas[f];
    }
  }
  for (let v = 0; v < n.length / 3; v++) {
    const l = Math.hypot(n[3 * v], n[3 * v + 1], n[3 * v + 2]) || 1;
    n[3 * v] /= l;
    n[3 * v + 1] /= l;
    n[3 * v + 2] /= l;
  }
  return n;
}

/** Dual-graph edge: two faces sharing a mesh edge. */
export interface DualEdge {
  f: number;
  g: number;
  length: number;
  angle: number; // angle between face normals, radians
  concave: boolean;
}

export function dualEdges(m: Mesh, geo = faceGeometry(m)): DualEdge[] {
  const nv = vertexCount(m);
  const owner = new Map<number, number>();
  const edges: DualEdge[] = [];
  const p = m.positions;
  const { normals, centroids } = geo;
  for (let f = 0; f < faceCount(m); f++) {
    for (let j = 0; j < 3; j++) {
      const a = m.indices[3 * f + j];
      const b = m.indices[3 * f + ((j + 1) % 3)];
      const key = a < b ? a * nv + b : b * nv + a;
      const g = owner.get(key);
      if (g === undefined) {
        owner.set(key, f);
        continue;
      }
      const length = Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
      const dot = normals[3 * f] * normals[3 * g] + normals[3 * f + 1] * normals[3 * g + 1] + normals[3 * f + 2] * normals[3 * g + 2];
      const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
      // concave if g's centroid lies in front of f's plane
      const dx = centroids[3 * g] - centroids[3 * f], dy = centroids[3 * g + 1] - centroids[3 * f + 1], dz = centroids[3 * g + 2] - centroids[3 * f + 2];
      const concave = dx * normals[3 * f] + dy * normals[3 * f + 1] + dz * normals[3 * f + 2] > 1e-12;
      edges.push({ f: g, g: f, length, angle, concave });
    }
  }
  return edges;
}

/** Vertex adjacency with edge lengths (CSR). */
export function vertexAdjacency(m: Mesh) {
  const nv = vertexCount(m);
  const sets: Set<number>[] = Array.from({ length: nv }, () => new Set());
  for (let f = 0; f < faceCount(m); f++) {
    for (let j = 0; j < 3; j++) {
      const a = m.indices[3 * f + j], b = m.indices[3 * f + ((j + 1) % 3)];
      sets[a].add(b);
      sets[b].add(a);
    }
  }
  return sets.map((s) => [...s]);
}

/** Binary min-heap keyed by number, used for Dijkstra. */
export class MinHeap {
  private keys: number[] = [];
  private vals: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, val: number) {
    const k = this.keys, v = this.vals;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop(): [number, number] {
    const k = this.keys, v = this.vals;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let s = i;
        if (l < k.length && k[l] < k[s]) s = l;
        if (r < k.length && k[r] < k[s]) s = r;
        if (s === i) break;
        [k[s], k[i]] = [k[i], k[s]];
        [v[s], v[i]] = [v[i], v[s]];
        i = s;
      }
    }
    return top;
  }
}

/** Deterministic PRNG (mulberry32). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function toMeshData(m: Mesh, digits = 5) {
  const f = 10 ** digits;
  return {
    positions: Array.from(m.positions, (x) => Math.round(x * f) / f),
    indices: Array.from(m.indices),
  };
}
