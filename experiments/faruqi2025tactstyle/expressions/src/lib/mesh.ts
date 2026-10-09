import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import type { ColoredMeshSummary, Grid } from "../../shared/types.ts";
import { sampleCubicWrapped } from "../../shared/grid.ts";
import { PIXEL_SIZE, type TextureImage } from "./image.ts";

/** Size of the normalized mesh's largest dimension, in mm. */
export const NORMALIZED_SIZE_MM = 100;
/** Physical size of one texture/heightfield tile on the surface, in mm. */
export const TILE_MM = 20;
export const TARGET_FACES = 60_000;
export const MAX_FACES = 260_000;

// ---------- mesh_1: loading ----------

export async function loadMeshFile(file: File): Promise<THREE.BufferGeometry> {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext === "stl") return new STLLoader().parse(await file.arrayBuffer());
  if (ext === "obj") {
    const group = new OBJLoader().parse(await file.text());
    const parts: THREE.BufferGeometry[] = [];
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const g = ((o as THREE.Mesh).geometry as THREE.BufferGeometry).clone();
        g.applyMatrix4(o.matrixWorld);
        parts.push(positionsOnly(g));
      }
    });
    if (!parts.length) throw new Error("OBJ contains no meshes");
    return concat(parts);
  }
  throw new Error("Unsupported file type — use .stl or .obj");
}

export const SAMPLE_MESHES: Record<string, () => THREE.BufferGeometry> = {
  "Rounded cube": () => {
    const g = new THREE.BoxGeometry(1, 1, 1, 8, 8, 8);
    const p = g.attributes.position as THREE.BufferAttribute, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const c = v.clone().clampScalar(-0.35, 0.35);
      const d = v.clone().sub(c);
      if (d.length() > 0) d.setLength(0.15);
      p.setXYZ(i, c.x + d.x, c.y + d.y, c.z + d.z);
    }
    return g;
  },
  Sphere: () => new THREE.IcosahedronGeometry(1, 3),
  Vase: () => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      pts.push(new THREE.Vector2(0.35 + 0.25 * Math.sin(t * Math.PI * 1.3) + 0.08 * t, t * 1.6));
    }
    pts.unshift(new THREE.Vector2(0, 0));
    return new THREE.LatheGeometry(pts, 48);
  },
  "Torus knot": () => new THREE.TorusKnotGeometry(1, 0.35, 160, 24),
  Torus: () => new THREE.TorusGeometry(1, 0.4, 32, 64),
};

function positionsOnly(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", ng.getAttribute("position").clone());
  return out;
}

function concat(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const total = parts.reduce((s, p) => s + p.attributes.position.count, 0);
  const arr = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) { arr.set(p.attributes.position.array as Float32Array, o); o += p.attributes.position.array.length; }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(arr, 3));
  return g;
}

export function faceCount(g: THREE.BufferGeometry): number {
  return g.index ? g.index.count / 3 : g.attributes.position.count / 3;
}

// ---------- [tool_1 modify]: mesh_1 -> normalized_mesh_1 ----------

/** Weld duplicate vertices, centre at the origin, scale the largest dimension to NORMALIZED_SIZE_MM. */
export function normalizeMesh(mesh: THREE.BufferGeometry): THREE.BufferGeometry {
  let g = positionsOnly(mesh);
  g = mergeVertices(g, 1e-4 * boundingSize(g));
  g.computeBoundingBox();
  const box = g.boundingBox!, size = new THREE.Vector3(), center = new THREE.Vector3();
  box.getSize(size); box.getCenter(center);
  const s = NORMALIZED_SIZE_MM / Math.max(size.x, size.y, size.z, 1e-9);
  g.translate(-center.x, -center.y, -center.z);
  g.scale(s, s, s);
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

function boundingSize(g: THREE.BufferGeometry) {
  g.computeBoundingBox();
  const s = new THREE.Vector3();
  g.boundingBox!.getSize(s);
  return Math.max(s.x, s.y, s.z, 1e-9);
}

// ---------- [tool_2 expand]: normalized_mesh_1 -> prepared_mesh_1 ----------

/** Midpoint (1→4) subdivision until the mesh has enough faces to carry fine relief. Shape is unchanged. */
export function subdivideMesh(mesh: THREE.BufferGeometry, target = TARGET_FACES): THREE.BufferGeometry {
  let pos = Array.from(mesh.attributes.position.array as Float32Array);
  let idx = Array.from(mesh.index!.array);
  while (idx.length / 3 < target && (idx.length / 3) * 4 <= MAX_FACES) {
    const mid = new Map<number, number>();
    const nv = () => pos.length / 3;
    const midpoint = (a: number, b: number) => {
      const key = a < b ? a * 4194304 + b : b * 4194304 + a;
      let m = mid.get(key);
      if (m === undefined) {
        m = nv();
        pos.push((pos[a * 3] + pos[b * 3]) / 2, (pos[a * 3 + 1] + pos[b * 3 + 1]) / 2, (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2);
        mid.set(key, m);
      }
      return m;
    };
    const next: number[] = [];
    for (let f = 0; f < idx.length; f += 3) {
      const a = idx[f], b = idx[f + 1], c = idx[f + 2];
      const ab = midpoint(a, b), bc = midpoint(b, c), ca = midpoint(c, a);
      next.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    idx = next;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

// ---------- triplanar projection shared by colouring and displacement ----------

function triplanar(px: number, py: number, pz: number, nx: number, ny: number, nz: number, sample: (u: number, v: number) => number[]): number[] {
  let wx = Math.abs(nx) ** 4, wy = Math.abs(ny) ** 4, wz = Math.abs(nz) ** 4;
  const s = wx + wy + wz || 1;
  wx /= s; wy /= s; wz /= s;
  const a = sample(pz / TILE_MM, py / TILE_MM), b = sample(px / TILE_MM, pz / TILE_MM), c = sample(px / TILE_MM, py / TILE_MM);
  return a.map((_, i) => a[i] * wx + b[i] * wy + c[i] * wz);
}

function pixelSampler(tex: TextureImage) {
  const d = tex.pixels.data, N = PIXEL_SIZE;
  return (u: number, v: number) => {
    const x = (((Math.floor(u * N) % N) + N) % N), y = (((Math.floor(-v * N) % N) + N) % N);
    const i = (y * N + x) * 4;
    return [d[i] / 255, d[i + 1] / 255, d[i + 2] / 255];
  };
}

// ---------- [tool_3 modify]: prepared_mesh + texture_prompt -> colored_mesh ----------

const BASE_GRAY = 0.72;

/**
 * Colour the mesh with the texture image by triplanar projection. With a vertex mask (process 3)
 * only the masked vertices take the texture; existing colours elsewhere are kept.
 */
export function colorMesh(mesh: THREE.BufferGeometry, tex: TextureImage, mask?: Float32Array): THREE.BufferGeometry {
  const g = mesh.clone();
  const p = g.attributes.position.array as Float32Array, n = g.attributes.normal.array as Float32Array;
  const prev = mesh.getAttribute("color")?.array as Float32Array | undefined;
  const colors = new Float32Array(p.length);
  const sampler = pixelSampler(tex);
  for (let i = 0; i < p.length / 3; i++) {
    const w = mask ? mask[i] : 1;
    const base = prev ? [prev[i * 3], prev[i * 3 + 1], prev[i * 3 + 2]] : [BASE_GRAY, BASE_GRAY, BASE_GRAY];
    const c = w > 0 ? triplanar(p[i * 3], p[i * 3 + 1], p[i * 3 + 2], n[i * 3], n[i * 3 + 1], n[i * 3 + 2], sampler) : base;
    for (let k = 0; k < 3; k++) colors[i * 3 + k] = base[k] * (1 - w) + c[k] * w;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

export function coloredMeshSummary(g: THREE.BufferGeometry, mask?: Float32Array): ColoredMeshSummary {
  g.computeBoundingBox();
  const s = new THREE.Vector3();
  g.boundingBox!.getSize(s);
  const count = g.attributes.position.count;
  const colored = mask ? mask.reduce((a, v) => a + (v > 0 ? 1 : 0), 0) / count : 1;
  return { vertexCount: count, faceCount: faceCount(g), sizeMm: [s.x, s.y, s.z], coloredFraction: colored };
}

// ---------- [tool_1 modify]: prepared_mesh + heightfield + magnification -> stylized mesh ----------

/** Displace vertices along their normals by heightfield × magnification (mm). Topology is unchanged. */
export function displaceMesh(mesh: THREE.BufferGeometry, heightfield: Grid, magnificationMm: number, mask?: Float32Array): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const src = mesh.attributes.position.array as Float32Array;
  const n = mesh.attributes.normal.array as Float32Array;
  const p = new Float32Array(src);
  const N = heightfield.size;
  const sampler = (u: number, v: number) => [sampleCubicWrapped(heightfield, u * N - 0.5, -v * N - 0.5)];
  for (let i = 0; i < p.length / 3; i++) {
    const w = mask ? mask[i] : 1;
    if (w <= 0) continue;
    const h = triplanar(src[i * 3], src[i * 3 + 1], src[i * 3 + 2], n[i * 3], n[i * 3 + 1], n[i * 3 + 2], sampler)[0];
    const d = h * magnificationMm * w;
    for (let k = 0; k < 3; k++) p[i * 3 + k] += n[i * 3 + k] * d;
  }
  g.setAttribute("position", new THREE.BufferAttribute(p, 3));
  g.setIndex(mesh.index!.clone());
  // Keep the pre-displacement normals as the displacement directions for later rounds,
  // and compute shading normals separately.
  g.setAttribute("baseNormal", (mesh.getAttribute("baseNormal") ?? mesh.attributes.normal).clone());
  if (mesh.getAttribute("color")) g.setAttribute("color", mesh.getAttribute("color").clone());
  g.computeVertexNormals();
  g.computeBoundingBox();
  return g;
}

/**
 * For repeated (per-segment) displacement we want to displace along the original surface
 * normals rather than the bumpy ones; this returns a view of the mesh whose `normal` is the base normal.
 */
export function withBaseNormals(mesh: THREE.BufferGeometry): THREE.BufferGeometry {
  const base = mesh.getAttribute("baseNormal");
  if (!base) return mesh;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", mesh.attributes.position);
  g.setAttribute("normal", base);
  g.setAttribute("baseNormal", base);
  if (mesh.getAttribute("color")) g.setAttribute("color", mesh.getAttribute("color"));
  g.setIndex(mesh.index);
  return g;
}

// ---------- [tool_1 execute]: -> exported mesh (binary STL) ----------

export function exportStl(mesh: THREE.BufferGeometry, filename: string) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", mesh.attributes.position);
  g.setIndex(mesh.index);
  const data = new STLExporter().parse(new THREE.Mesh(g), { binary: true }) as DataView;
  const blob = new Blob([data.buffer as ArrayBuffer], { type: "model/stl" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
