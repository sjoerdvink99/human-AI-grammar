// mesh_1 loading (STL / OBJ / PLY) and mesh_3 export.
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import type { MeshData } from '../../shared/types';

/** Reads a mesh file into a triangle soup (flat xyz positions, 3 vertices per face). */
export async function readMeshFile(file: File): Promise<{ positions: number[] }> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  const geoms: THREE.BufferGeometry[] = [];
  if (ext === 'stl') {
    geoms.push(new STLLoader().parse(await file.arrayBuffer()));
  } else if (ext === 'ply') {
    geoms.push(new PLYLoader().parse(await file.arrayBuffer()));
  } else if (ext === 'obj') {
    const obj = new OBJLoader().parse(await file.text());
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) geoms.push((o as THREE.Mesh).geometry.clone().applyMatrix4(o.matrixWorld));
    });
  } else {
    throw new Error('Supported formats: .stl, .obj, .ply');
  }
  const positions: number[] = [];
  for (const g0 of geoms) {
    const g = g0.index ? g0.toNonIndexed() : g0;
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) positions.push(p.getX(i), p.getY(i), p.getZ(i));
  }
  if (positions.length < 9) throw new Error('No triangles found in file');
  return { positions };
}

/** Binary STL of a mesh, scaled back to the input units. */
export function meshToStl(mesh: MeshData, scale: number): Blob {
  const nf = mesh.indices.length / 3;
  const buf = new ArrayBuffer(84 + nf * 50);
  const dv = new DataView(buf);
  dv.setUint32(80, nf, true);
  const p = mesh.positions;
  for (let f = 0; f < nf; f++) {
    const o = 84 + f * 50;
    const v = [0, 1, 2].map((j) => mesh.indices[3 * f + j] * 3);
    const a = new THREE.Vector3(p[v[0]], p[v[0] + 1], p[v[0] + 2]);
    const b = new THREE.Vector3(p[v[1]], p[v[1] + 1], p[v[1] + 2]);
    const c = new THREE.Vector3(p[v[2]], p[v[2] + 1], p[v[2] + 2]);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    [n.x, n.y, n.z].forEach((x, k) => dv.setFloat32(o + 4 * k, x, true));
    [a, b, c].forEach((pt, j) => {
      // export Z-up (printing convention): (x, y, z) -> (x, -z, y)
      dv.setFloat32(o + 12 + 12 * j, pt.x * scale, true);
      dv.setFloat32(o + 16 + 12 * j, -pt.z * scale, true);
      dv.setFloat32(o + 20 + 12 * j, pt.y * scale, true);
    });
  }
  return new Blob([buf], { type: 'model/stl' });
}

export function download(blob: Blob | string, filename: string) {
  const url = typeof blob === 'string' ? blob : URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  if (typeof blob !== 'string') setTimeout(() => URL.revokeObjectURL(url), 1000);
}
