import * as THREE from 'three';
import type { MeshData } from '../../shared/types';

export const SEGMENT_PALETTE = [
  '#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7',
  '#9c755f', '#bab0ac', '#1f77b4', '#8c564b', '#17becf', '#bcbd22', '#7f7f7f', '#d62728',
];
export const LABEL_COLORS = { functional: '#7d8ca3', aesthetic: '#f0a040' } as const;

/** Builds a non-indexed geometry so each face can be coloured independently and picked by index. */
export function buildGeometry(mesh: MeshData, faceColor?: (face: number) => THREE.Color): THREE.BufferGeometry {
  const nf = mesh.indices.length / 3;
  const pos = new Float32Array(nf * 9);
  const col = new Float32Array(nf * 9);
  for (let f = 0; f < nf; f++) {
    const fc = faceColor?.(f);
    for (let j = 0; j < 3; j++) {
      const v = mesh.indices[3 * f + j];
      for (let k = 0; k < 3; k++) pos[9 * f + 3 * j + k] = mesh.positions[3 * v + k];
      if (fc) {
        col[9 * f + 3 * j] = fc.r;
        col[9 * f + 3 * j + 1] = fc.g;
        col[9 * f + 3 * j + 2] = fc.b;
      } else if (mesh.colors) {
        for (let k = 0; k < 3; k++) col[9 * f + 3 * j + k] = mesh.colors[3 * v + k];
      } else {
        col.fill(0.75, 9 * f + 3 * j, 9 * f + 3 * j + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // smooth shading needs shared normals: compute on indexed copy then transfer
  const idx = new THREE.BufferGeometry();
  idx.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(mesh.positions), 3));
  idx.setIndex(mesh.indices);
  idx.computeVertexNormals();
  const vn = idx.getAttribute('normal');
  const nrm = new Float32Array(nf * 9);
  for (let f = 0; f < nf; f++) for (let j = 0; j < 3; j++) {
    const v = mesh.indices[3 * f + j];
    nrm[9 * f + 3 * j] = vn.getX(v);
    nrm[9 * f + 3 * j + 1] = vn.getY(v);
    nrm[9 * f + 3 * j + 2] = vn.getZ(v);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  idx.dispose();
  return g;
}

export function makeMaterial() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.05, side: THREE.DoubleSide });
}

export function addLights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.4));
  const d = new THREE.DirectionalLight(0xffffff, 1.6);
  d.position.set(2, 3, 2);
  scene.add(d);
  const d2 = new THREE.DirectionalLight(0xffffff, 0.5);
  d2.position.set(-2, 1, -1.5);
  scene.add(d2);
}

/** Lays out n meshes side by side along x, returning the offsets used. */
export function sideBySideOffsets(n: number, spacing = 1.1) {
  return Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * spacing);
}
