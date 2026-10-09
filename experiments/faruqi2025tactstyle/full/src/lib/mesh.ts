// Mesh type and the tool_1 / tool_2 geometric steps (normalise, subdivide).

export interface Mesh {
  positions: Float32Array; // 3 per vertex
  indices: Uint32Array; // 3 per triangle
  normals: Float32Array; // 3 per vertex
  colors: Float32Array | null; // 3 per vertex, linear [0,1]
}

export const vertexCount = (m: Mesh) => m.positions.length / 3;
export const triangleCount = (m: Mesh) => m.indices.length / 3;

export function cloneMesh(m: Mesh): Mesh {
  return {
    positions: m.positions.slice(),
    indices: m.indices.slice(),
    normals: m.normals.slice(),
    colors: m.colors ? m.colors.slice() : null,
  };
}

/** Area-weighted vertex normals. */
export function computeNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const n = new Float32Array(positions.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      n[i] += nx; n[i + 1] += ny; n[i + 2] += nz;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}

/** Build an indexed mesh from (possibly non-indexed) positions, welding coincident vertices. */
export function weldMesh(positions: ArrayLike<number>, indices?: ArrayLike<number> | null, eps = 1e-5): Mesh {
  const map = new Map<string, number>();
  const outPos: number[] = [];
  const remap = new Uint32Array(positions.length / 3);
  for (let i = 0; i < positions.length / 3; i++) {
    const x = positions[3 * i], y = positions[3 * i + 1], z = positions[3 * i + 2];
    const key = `${Math.round(x / eps)},${Math.round(y / eps)},${Math.round(z / eps)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = outPos.length / 3;
      map.set(key, id);
      outPos.push(x, y, z);
    }
    remap[i] = id;
  }
  const src = indices ?? Array.from({ length: positions.length / 3 }, (_, i) => i);
  const outIdx: number[] = [];
  for (let t = 0; t < src.length; t += 3) {
    const a = remap[src[t]], b = remap[src[t + 1]], c = remap[src[t + 2]];
    if (a === b || b === c || a === c) continue; // drop degenerate triangles
    outIdx.push(a, b, c);
  }
  const p = new Float32Array(outPos);
  const idx = new Uint32Array(outIdx);
  return { positions: p, indices: idx, normals: computeNormals(p, idx), colors: null };
}

export function boundingBox(positions: Float32Array) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], positions[i + k]);
      max[k] = Math.max(max[k], positions[i + k]);
    }
  }
  return { min, max, size: max.map((v, k) => v - min[k]) };
}

/** [tool_1 modify]: mesh → normalized_mesh. Centres the bounding box and scales the largest side to 1. */
export function normalizeMesh(mesh: Mesh): Mesh {
  const { min, max, size } = boundingBox(mesh.positions);
  const s = 1 / (Math.max(...size) || 1);
  const c = min.map((v, k) => (v + max[k]) / 2);
  const p = new Float32Array(mesh.positions.length);
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) p[i + k] = (mesh.positions[i + k] - c[k]) * s;
  }
  return { positions: p, indices: mesh.indices.slice(), normals: computeNormals(p, mesh.indices), colors: mesh.colors?.slice() ?? null };
}

/** One 1→4 midpoint subdivision step (shared edge midpoints are reused). */
export function subdivideOnce(mesh: Mesh): Mesh {
  const pos: number[] = Array.from(mesh.positions);
  const col: number[] | null = mesh.colors ? Array.from(mesh.colors) : null;
  const edgeMid = new Map<number, number>();
  const nv = mesh.positions.length / 3;
  const mid = (a: number, b: number) => {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = lo * nv + hi;
    let m = edgeMid.get(key);
    if (m === undefined) {
      m = pos.length / 3;
      pos.push((pos[3 * a] + pos[3 * b]) / 2, (pos[3 * a + 1] + pos[3 * b + 1]) / 2, (pos[3 * a + 2] + pos[3 * b + 2]) / 2);
      if (col) col.push((col[3 * a] + col[3 * b]) / 2, (col[3 * a + 1] + col[3 * b + 1]) / 2, (col[3 * a + 2] + col[3 * b + 2]) / 2);
      edgeMid.set(key, m);
    }
    return m;
  };
  const idx = new Uint32Array(mesh.indices.length * 4);
  let o = 0;
  for (let t = 0; t < mesh.indices.length; t += 3) {
    const a = mesh.indices[t], b = mesh.indices[t + 1], c = mesh.indices[t + 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    idx.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], o);
    o += 12;
  }
  const p = new Float32Array(pos);
  return { positions: p, indices: idx, normals: computeNormals(p, idx), colors: col ? new Float32Array(col) : null };
}

/**
 * [tool_2 expand]: normalized_mesh → prepared_mesh.
 * Splits long edges first is not needed for typical inputs; we apply uniform midpoint
 * subdivision until the triangle budget would be exceeded.
 */
export function subdivideMesh(mesh: Mesh, maxTriangles = 200_000): Mesh {
  let m = mesh;
  while (triangleCount(m) * 4 <= maxTriangles) m = subdivideOnce(m);
  return m;
}

/** Vertex adjacency in CSR form. */
export function vertexAdjacency(mesh: Mesh): { offsets: Uint32Array; neighbors: Uint32Array } {
  const nv = vertexCount(mesh);
  const deg = new Uint32Array(nv + 1);
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      deg[idx[t + e]] += 2;
    }
  }
  const offsets = new Uint32Array(nv + 1);
  for (let i = 0; i < nv; i++) offsets[i + 1] = offsets[i] + deg[i];
  const fill = offsets.slice(0, nv);
  const neighbors = new Uint32Array(offsets[nv]);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    neighbors[fill[a]++] = b; neighbors[fill[a]++] = c;
    neighbors[fill[b]++] = a; neighbors[fill[b]++] = c;
    neighbors[fill[c]++] = a; neighbors[fill[c]++] = b;
  }
  return { offsets, neighbors };
}
