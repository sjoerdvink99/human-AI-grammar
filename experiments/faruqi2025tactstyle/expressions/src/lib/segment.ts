import * as THREE from "three";

/** segments_1 (selection spatial)*: a partition of the prepared mesh's faces. */
export interface Segmentation {
  faceSegment: Int32Array;
  segments: { id: number; faceCount: number; color: [number, number, number] }[];
}

const PALETTE: [number, number, number][] = [
  [0.89, 0.42, 0.36], [0.36, 0.62, 0.86], [0.5, 0.78, 0.45], [0.95, 0.75, 0.3], [0.67, 0.5, 0.85],
  [0.35, 0.8, 0.78], [0.93, 0.55, 0.75], [0.7, 0.7, 0.4], [0.55, 0.45, 0.35], [0.4, 0.5, 0.7],
  [0.85, 0.6, 0.45], [0.45, 0.7, 0.6],
];

/**
 * [tool_3 decompose]: prepared_mesh -> segments*.
 * Region growing over face adjacency: a face joins a region if its normal is within
 * `regionAngle` of the region's seed normal and within `creaseAngle` of its neighbour.
 * Regions smaller than `minFraction` of the mesh are merged into their largest neighbour,
 * then the smallest regions are merged until at most `maxSegments` remain.
 */
export function segmentMesh(mesh: THREE.BufferGeometry, opts = { regionAngle: 50, creaseAngle: 30, minFraction: 0.015, maxSegments: 12 }): Segmentation {
  const idx = mesh.index!.array, pos = mesh.attributes.position.array as Float32Array;
  const F = idx.length / 3;
  const fn = new Float32Array(F * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let f = 0; f < F; f++) {
    a.fromArray(pos, idx[f * 3] * 3); b.fromArray(pos, idx[f * 3 + 1] * 3); c.fromArray(pos, idx[f * 3 + 2] * 3);
    const n = b.sub(a).cross(c.sub(a)).normalize();
    fn[f * 3] = n.x; fn[f * 3 + 1] = n.y; fn[f * 3 + 2] = n.z;
  }
  // edge -> faces adjacency
  const edgeFace = new Map<number, number>();
  const nbrs: number[][] = Array.from({ length: F }, () => []);
  for (let f = 0; f < F; f++)
    for (let k = 0; k < 3; k++) {
      const u = idx[f * 3 + k], v = idx[f * 3 + ((k + 1) % 3)];
      const key = u < v ? u * 4194304 + v : v * 4194304 + u;
      const other = edgeFace.get(key);
      if (other === undefined) edgeFace.set(key, f);
      else { nbrs[f].push(other); nbrs[other].push(f); }
    }
  const dot = (i: number, j: number) => fn[i * 3] * fn[j * 3] + fn[i * 3 + 1] * fn[j * 3 + 1] + fn[i * 3 + 2] * fn[j * 3 + 2];
  const cosRegion = Math.cos((opts.regionAngle * Math.PI) / 180), cosCrease = Math.cos((opts.creaseAngle * Math.PI) / 180);
  const seg = new Int32Array(F).fill(-1);
  let nseg = 0;
  for (let s = 0; s < F; s++) {
    if (seg[s] !== -1) continue;
    const id = nseg++;
    seg[s] = id;
    const queue = [s];
    for (let qi = 0; qi < queue.length; qi++) {
      const f = queue[qi];
      for (const g of nbrs[f]) {
        if (seg[g] !== -1) continue;
        if (dot(g, s) >= cosRegion && dot(g, f) >= cosCrease) { seg[g] = id; queue.push(g); }
      }
    }
  }
  // merge small regions on the region adjacency graph
  const size = new Map<number, number>();
  const adj = new Map<number, Map<number, number>>();
  for (let f = 0; f < F; f++) {
    size.set(seg[f], (size.get(seg[f]) ?? 0) + 1);
    for (const g of nbrs[f]) {
      if (seg[g] === seg[f]) continue;
      if (!adj.has(seg[f])) adj.set(seg[f], new Map());
      const m = adj.get(seg[f])!;
      m.set(seg[g], (m.get(seg[g]) ?? 0) + 1);
    }
  }
  const parent = new Map<number, number>();
  const minSize = Math.ceil(F * opts.minFraction);
  const frozen = new Set<number>();
  for (;;) {
    let small = -1, smallSize = Infinity;
    for (const [r, n] of size) if (!frozen.has(r) && n < smallSize) { small = r; smallSize = n; }
    if (small === -1 || (smallSize >= minSize && size.size <= opts.maxSegments)) break;
    const border = adj.get(small) ?? new Map<number, number>();
    let target = -1, best = -1;
    for (const [k, v] of border) if (v > best) { best = v; target = k; }
    if (target === -1) {
      // isolated shell: keep it unless there are too many segments
      if (size.size <= opts.maxSegments) { frozen.add(small); continue; }
      let big = -1, bigSize = -1;
      for (const [r, n] of size) if (r !== small && n > bigSize) { big = r; bigSize = n; }
      target = big;
    }
    parent.set(small, target);
    size.set(target, size.get(target)! + smallSize);
    size.delete(small);
    const tm = adj.get(target) ?? new Map<number, number>();
    tm.delete(small);
    for (const [k, v] of border) {
      if (k === target) continue;
      tm.set(k, (tm.get(k) ?? 0) + v);
      const km = adj.get(k)!;
      km.set(target, (km.get(target) ?? 0) + (km.get(small) ?? 0));
      km.delete(small);
    }
    adj.set(target, tm);
    adj.delete(small);
  }
  const find = (r: number): number => { let x = r; while (parent.has(x)) x = parent.get(x)!; return x; };
  for (let f = 0; f < F; f++) seg[f] = find(seg[f]);
  // relabel 0..n-1, largest first
  const sizes = new Map<number, number>();
  for (let f = 0; f < F; f++) sizes.set(seg[f], (sizes.get(seg[f]) ?? 0) + 1);
  const order = [...sizes.entries()].sort((x, y) => y[1] - x[1]);
  const relabel = new Map(order.map(([k], i) => [k, i]));
  const faceSegment = new Int32Array(F);
  for (let f = 0; f < F; f++) faceSegment[f] = relabel.get(seg[f])!;
  return {
    faceSegment,
    segments: order.map(([, n], i) => ({ id: i, faceCount: n, color: PALETTE[i % PALETTE.length] })),
  };
}

/** selected_segment as a per-vertex weight: the fraction of a vertex's faces that lie in the segment. */
export function vertexMask(mesh: THREE.BufferGeometry, seg: Segmentation, segmentId: number): Float32Array {
  const idx = mesh.index!.array, V = mesh.attributes.position.count;
  const inSeg = new Float32Array(V), total = new Float32Array(V);
  for (let f = 0; f < idx.length / 3; f++) {
    const hit = seg.faceSegment[f] === segmentId ? 1 : 0;
    for (let k = 0; k < 3; k++) { inSeg[idx[f * 3 + k]] += hit; total[idx[f * 3 + k]] += 1; }
  }
  for (let v = 0; v < V; v++) inSeg[v] = total[v] ? inSeg[v] / total[v] : 0;
  return inSeg;
}

/** Non-indexed copy coloured per face by segment (for display and picking). */
export function segmentDisplayGeometry(mesh: THREE.BufferGeometry, seg: Segmentation, selected: number | null, tint = 0.75): THREE.BufferGeometry {
  const g = mesh.index ? mesh.toNonIndexed() : mesh.clone();
  const F = g.attributes.position.count / 3;
  const colors = new Float32Array(F * 9);
  const base = mesh.getAttribute("color") ? (g.getAttribute("color").array as Float32Array) : null;
  for (let f = 0; f < F; f++) {
    const s = seg.faceSegment[f];
    const col = seg.segments[s].color;
    const t = selected === null ? tint : s === selected ? 0.95 : 0.25;
    for (let k = 0; k < 3; k++)
      for (let ch = 0; ch < 3; ch++) {
        const under = base ? base[(f * 3 + k) * 3 + ch] : 0.75;
        colors[(f * 3 + k) * 3 + ch] = col[ch] * t + under * (1 - t);
      }
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
