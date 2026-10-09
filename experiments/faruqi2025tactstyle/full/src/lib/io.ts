// Browser-side I/O: mesh loading/export (tool_1 execute), images ↔ canvas, sample meshes.

import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import { PLYExporter } from 'three/examples/jsm/exporters/PLYExporter.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Mesh, weldMesh } from './mesh';
import { ImageGray, TextureImage, luminance } from './image';
import { SAMPLE_RES } from './samples';

export function geometryToMesh(geo: THREE.BufferGeometry): Mesh {
  const pos = geo.getAttribute('position').array as ArrayLike<number>;
  const idx = geo.getIndex()?.array as ArrayLike<number> | undefined;
  return weldMesh(pos, idx ?? null);
}

export async function loadMeshFile(file: File): Promise<Mesh> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'stl') return geometryToMesh(new STLLoader().parse(await file.arrayBuffer()));
  if (ext === 'ply') return geometryToMesh(new PLYLoader().parse(await file.arrayBuffer()));
  if (ext === 'obj') {
    const group = new OBJLoader().parse(await file.text());
    const geos: THREE.BufferGeometry[] = [];
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const g = (o as THREE.Mesh).geometry.clone();
        g.applyMatrix4(o.matrixWorld);
        const p = new THREE.BufferGeometry();
        p.setAttribute('position', g.getAttribute('position'));
        if (g.getIndex()) p.setIndex(g.getIndex());
        geos.push(p.index ? p.toNonIndexed() : p);
      }
    });
    if (!geos.length) throw new Error('OBJ file contains no meshes');
    return geometryToMesh(mergeGeometries(geos));
  }
  throw new Error(`Unsupported mesh format ".${ext}" — use STL, OBJ or PLY`);
}

export function meshToGeometry(mesh: Mesh, colors?: Float32Array | null): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  const c = colors ?? mesh.colors;
  if (c) g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  g.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  g.computeBoundingSphere();
  return g;
}

export type ExportFormat = 'stl' | 'ply';

/** [tool_1 execute]: stylized mesh → exported file (scaled to `sizeMm` for printing). */
export function exportMesh(mesh: Mesh, format: ExportFormat, basename: string, sizeMm = 80): void {
  const geo = meshToGeometry(mesh);
  geo.scale(sizeMm, sizeMm, sizeMm);
  // Z-up for slicers: three.js uses Y-up.
  geo.rotateX(Math.PI / 2);
  const obj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: !!mesh.colors }));
  let blob: Blob;
  if (format === 'stl') {
    const data = new STLExporter().parse(obj, { binary: true }) as unknown as DataView;
    blob = new Blob([data.buffer as ArrayBuffer], { type: 'model/stl' });
  } else {
    let out: ArrayBuffer | string = '';
    new PLYExporter().parse(obj, (r) => { out = r as ArrayBuffer; }, { binary: true });
    blob = new Blob([out], { type: 'application/octet-stream' });
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${basename}.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------------------------------------------------------------------
// images

export async function textureFromFile(file: File, res = SAMPLE_RES): Promise<TextureImage> {
  const bmp = await createImageBitmap(file);
  const c = document.createElement('canvas');
  c.width = res; c.height = res;
  const ctx = c.getContext('2d')!;
  const s = Math.min(bmp.width, bmp.height); // centre square crop
  ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, res, res);
  const px = ctx.getImageData(0, 0, res, res).data;
  const rgb = new Float32Array(res * res * 3);
  for (let i = 0; i < res * res; i++) {
    rgb[3 * i] = px[4 * i] / 255; rgb[3 * i + 1] = px[4 * i + 1] / 255; rgb[3 * i + 2] = px[4 * i + 2] / 255;
  }
  return { name: file.name.replace(/\.[^.]+$/, ''), w: res, h: res, rgb, gray: luminance(rgb, res, res) };
}

export async function grayFromFile(file: File, res = SAMPLE_RES): Promise<ImageGray> {
  return (await textureFromFile(file, res)).gray;
}

export function textureToDataUrl(t: TextureImage): string {
  const c = document.createElement('canvas');
  c.width = t.w; c.height = t.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(t.w, t.h);
  for (let i = 0; i < t.w * t.h; i++) {
    img.data[4 * i] = t.rgb[3 * i] * 255; img.data[4 * i + 1] = t.rgb[3 * i + 1] * 255;
    img.data[4 * i + 2] = t.rgb[3 * i + 2] * 255; img.data[4 * i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

export function grayToDataUrl(g: ImageGray): string {
  const c = document.createElement('canvas');
  c.width = g.w; c.height = g.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(g.w, g.h);
  for (let i = 0; i < g.w * g.h; i++) {
    const v = Math.min(255, Math.max(0, g.data[i] * 255));
    img.data[4 * i] = v; img.data[4 * i + 1] = v; img.data[4 * i + 2] = v; img.data[4 * i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------
// sample meshes

function lathe(profile: [number, number][], segs = 64) {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segs);
}

export const SAMPLE_MESHES: Record<string, () => Mesh> = {
  Sphere: () => geometryToMesh(new THREE.IcosahedronGeometry(1, 3)),
  'Torus knot': () => geometryToMesh(new THREE.TorusKnotGeometry(1, 0.35, 160, 24)),
  Vase: () => geometryToMesh(lathe([[0, 0], [0.5, 0], [0.7, 0.4], [0.75, 0.8], [0.5, 1.4], [0.35, 1.8], [0.45, 2.1], [0, 2.1]])),
  Snowman: () => {
    const a = new THREE.IcosahedronGeometry(1, 3);
    const b = new THREE.IcosahedronGeometry(0.7, 3).translate(0, 1.5, 0);
    const c = new THREE.IcosahedronGeometry(0.45, 3).translate(0, 2.55, 0);
    const hat = new THREE.CylinderGeometry(0.3, 0.3, 0.5, 32).translate(0, 3.1, 0).toNonIndexed();
    return geometryToMesh(mergeGeometries([a, b, c, hat].map((g) => {
      const p = new THREE.BufferGeometry();
      p.setAttribute('position', g.getAttribute('position'));
      if (g.getIndex()) p.setIndex(g.getIndex());
      return p.index ? p.toNonIndexed() : p;
    })));
  },
  Cube: () => geometryToMesh(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2)),
};
