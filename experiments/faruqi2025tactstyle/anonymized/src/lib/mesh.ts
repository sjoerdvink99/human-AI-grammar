/** [tool_1 execute] heightmap (+ its render) -> 3D mesh (r14, r22), plus STL export. */
import type { Heightmap } from './heightmap';

export interface Mesh {
  positions: Float32Array; // xyz triples
  indices: Uint32Array;
  /** per-vertex UVs so the render (r13 / r21) can be draped as texture */
  uvs: Float32Array;
  sizeX: number;
  sizeZ: number;
  maxHeight: number;
}

/**
 * Builds a closed solid (top surface + skirt + base) so the result is printable.
 * Units: millimetres, footprint `size` mm, elevation 0..1 mapped to `base`..`base + relief` mm.
 */
export function tool1BuildMesh(hm: Heightmap, size = 100, relief = 20, base = 3, step = 1): Mesh {
  const nx = Math.floor((hm.w - 1) / step) + 1;
  const nz = Math.floor((hm.h - 1) / step) + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const h = (i: number, j: number) => hm.data[Math.min(hm.h - 1, j * step) * hm.w + Math.min(hm.w - 1, i * step)];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      pos.push((i / (nx - 1) - 0.5) * size, base + Math.max(0, h(i, j)) * relief, (j / (nz - 1) - 0.5) * size);
      uv.push(i / (nx - 1), 1 - j / (nz - 1));
    }
  const top = (i: number, j: number) => j * nx + i;
  for (let j = 0; j < nz - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = top(i, j), b = top(i + 1, j), c = top(i, j + 1), d = top(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
  // perimeter ring (clockwise seen from above), then skirt down to y=0 and a flat base
  const ring: number[] = [];
  for (let i = 0; i < nx; i++) ring.push(top(i, 0));
  for (let j = 1; j < nz; j++) ring.push(top(nx - 1, j));
  for (let i = nx - 2; i >= 0; i--) ring.push(top(i, nz - 1));
  for (let j = nz - 2; j > 0; j--) ring.push(top(0, j));
  const bottomStart = pos.length / 3;
  for (const r of ring) {
    pos.push(pos[r * 3], 0, pos[r * 3 + 2]);
    uv.push(uv[r * 2], uv[r * 2 + 1]);
  }
  for (let k = 0; k < ring.length; k++) {
    const k2 = (k + 1) % ring.length;
    const t1 = ring[k], t2 = ring[k2], b1 = bottomStart + k, b2 = bottomStart + k2;
    idx.push(t1, t2, b1, t2, b2, b1);
  }
  // base: fan around centre
  const centre = pos.length / 3;
  pos.push(0, 0, 0);
  uv.push(0.5, 0.5);
  for (let k = 0; k < ring.length; k++) idx.push(centre, bottomStart + ((k + 1) % ring.length), bottomStart + k);
  return {
    positions: new Float32Array(pos),
    indices: new Uint32Array(idx),
    uvs: new Float32Array(uv),
    sizeX: size,
    sizeZ: size,
    maxHeight: base + relief,
  };
}

/** Binary STL for download. */
export function meshToStl(mesh: Mesh): ArrayBuffer {
  const tris = mesh.indices.length / 3;
  const buf = new ArrayBuffer(84 + tris * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, tris, true);
  const p = mesh.positions;
  let o = 84;
  for (let t = 0; t < tris; t++) {
    const ia = mesh.indices[t * 3] * 3, ib = mesh.indices[t * 3 + 1] * 3, ic = mesh.indices[t * 3 + 2] * 3;
    // STL is Z-up: map (x, y, z) -> (x, -z, y)
    const v = (i: number) => [p[i], -p[i + 2], p[i + 1]];
    const A = v(ia), B = v(ib), C = v(ic);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const w = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const nl = Math.hypot(n[0], n[1], n[2]) || 1;
    for (const val of [n[0] / nl, n[1] / nl, n[2] / nl, ...A, ...B, ...C]) {
      dv.setFloat32(o, val, true);
      o += 4;
    }
    dv.setUint16(o, 0, true);
    o += 2;
  }
  return buf;
}
