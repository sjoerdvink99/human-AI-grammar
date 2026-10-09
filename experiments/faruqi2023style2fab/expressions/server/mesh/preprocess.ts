// [tool_1 modify]: mesh_1 (raw triangle soup) -> mesh_2 (clean, normalised, regular resolution).
import { Mesh, bbox, faceCount, weld } from './geometry.ts';

export interface PreprocessOptions {
  upAxis: 'y' | 'z';
  minFaces?: number;
  maxFaces?: number;
}

export interface Preprocessed {
  mesh: Mesh;
  /** multiply normalised coordinates by scale to get back to input units */
  scale: number;
  faceAttr?: Int32Array;
  operations: string[];
}

export function preprocessMesh(
  rawPositions: ArrayLike<number>,
  rawIndices: ArrayLike<number> | undefined,
  opts: PreprocessOptions,
  rawFaceAttr?: ArrayLike<number>,
): Preprocessed {
  const operations: string[] = [];
  const inputFaces = rawIndices ? rawIndices.length / 3 : rawPositions.length / 9;
  if (inputFaces < 4) throw new Error('Mesh has too few triangles');

  const welded = weld(rawPositions, rawIndices);
  let mesh: Mesh = welded;
  let attr = rawFaceAttr ? Int32Array.from(welded.faceMap, (f) => rawFaceAttr[f]) : undefined;
  operations.push(`welded ${rawPositions.length / 3} → ${mesh.positions.length / 3} vertices, removed ${inputFaces - faceCount(mesh)} degenerate/duplicate faces`);

  // Orient: y is up in the app.
  if (opts.upAxis === 'z') {
    const p = mesh.positions;
    for (let i = 0; i < p.length; i += 3) {
      const y = p[i + 1], z = p[i + 2];
      p[i + 1] = z;
      p[i + 2] = -y;
    }
    operations.push('rotated Z-up to Y-up');
  }

  // Normalise: centre in x/z, rest on y = 0, bbox diagonal = 1.
  const { min, max, diag } = bbox(mesh.positions);
  const cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2;
  const s = 1 / diag;
  const p = mesh.positions;
  for (let i = 0; i < p.length; i += 3) {
    p[i] = (p[i] - cx) * s;
    p[i + 1] = (p[i + 1] - min[1]) * s;
    p[i + 2] = (p[i + 2] - cz) * s;
  }
  operations.push('centred on the build plate and scaled to unit diagonal');

  const minFaces = opts.minFaces ?? 20000;
  const maxFaces = opts.maxFaces ?? 60000;
  if (faceCount(mesh) > maxFaces) {
    const before = faceCount(mesh);
    const r = clusterDecimate(mesh, maxFaces * 0.8, attr);
    mesh = r.mesh;
    attr = r.attr;
    operations.push(`decimated ${before} → ${faceCount(mesh)} faces (vertex clustering)`);
  }
  while (faceCount(mesh) < minFaces && faceCount(mesh) * 4 <= maxFaces * 1.34) {
    const before = faceCount(mesh);
    const r = subdivide(mesh, attr);
    mesh = r.mesh;
    attr = r.attr;
    operations.push(`subdivided ${before} → ${faceCount(mesh)} faces (midpoint)`);
  }
  return { mesh, scale: diag, faceAttr: attr, operations };
}

/** 1-to-4 midpoint subdivision; shared edges share midpoints so no cracks appear. */
export function subdivide(m: Mesh, attr?: Int32Array) {
  const nv = m.positions.length / 3;
  const pos = Array.from(m.positions);
  const mids = new Map<number, number>();
  const mid = (a: number, b: number) => {
    const key = a < b ? a * nv + b : b * nv + a;
    let id = mids.get(key);
    if (id === undefined) {
      id = pos.length / 3;
      pos.push((pos[3 * a] + pos[3 * b]) / 2, (pos[3 * a + 1] + pos[3 * b + 1]) / 2, (pos[3 * a + 2] + pos[3 * b + 2]) / 2);
      mids.set(key, id);
    }
    return id;
  };
  const idx: number[] = [];
  const newAttr: number[] = [];
  for (let f = 0; f < m.indices.length / 3; f++) {
    const a = m.indices[3 * f], b = m.indices[3 * f + 1], c = m.indices[3 * f + 2];
    const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
    idx.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    if (attr) newAttr.push(attr[f], attr[f], attr[f], attr[f]);
  }
  return {
    mesh: { positions: Float64Array.from(pos), indices: Uint32Array.from(idx) },
    attr: attr ? Int32Array.from(newAttr) : undefined,
  };
}

/** Grid vertex-clustering decimation. */
export function clusterDecimate(m: Mesh, targetFaces: number, attr?: Int32Array) {
  let area = 0;
  const p = m.positions;
  for (let f = 0; f < m.indices.length / 3; f++) {
    const a = 3 * m.indices[3 * f], b = 3 * m.indices[3 * f + 1], c = 3 * m.indices[3 * f + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    area += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  let cell = Math.sqrt((2 * area) / targetFaces);
  for (let attempt = 0; attempt < 6; attempt++) {
    const keyOf = new Map<string, number>();
    const sum: number[] = [];
    const cnt: number[] = [];
    const remap = new Int32Array(p.length / 3);
    for (let v = 0; v < p.length / 3; v++) {
      const key = `${Math.floor(p[3 * v] / cell)},${Math.floor(p[3 * v + 1] / cell)},${Math.floor(p[3 * v + 2] / cell)}`;
      let id = keyOf.get(key);
      if (id === undefined) {
        id = cnt.length;
        keyOf.set(key, id);
        sum.push(0, 0, 0);
        cnt.push(0);
      }
      sum[3 * id] += p[3 * v];
      sum[3 * id + 1] += p[3 * v + 1];
      sum[3 * id + 2] += p[3 * v + 2];
      cnt[id]++;
      remap[v] = id;
    }
    const pos = sum.map((s, i) => s / cnt[Math.floor(i / 3)]);
    const idx: number[] = [];
    const remapped: number[] = [];
    for (let f = 0; f < m.indices.length / 3; f++) {
      idx.push(remap[m.indices[3 * f]], remap[m.indices[3 * f + 1]], remap[m.indices[3 * f + 2]]);
    }
    const w = weld(pos, idx, 1e-9);
    if (attr) for (const f of w.faceMap) remapped.push(attr[f]);
    if (w.indices.length / 3 <= targetFaces * 1.25 || attempt === 5) {
      return { mesh: { positions: w.positions, indices: w.indices }, attr: attr ? Int32Array.from(remapped) : undefined };
    }
    cell *= 1.25;
  }
  throw new Error('unreachable');
}
