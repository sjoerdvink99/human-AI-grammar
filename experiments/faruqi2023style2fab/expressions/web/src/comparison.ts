// [tool_3 translate]: mesh_2 + mesh_3 -> comparison_1 (artifact visual).
// Deterministic offscreen rendering of both meshes from the same camera, side by side, as a PNG.
import * as THREE from 'three';
import type { MeshData } from '../../shared/types';
import { addLights, buildGeometry, makeMaterial } from './three-utils';

const VIEWS = [
  { name: 'front-left', pos: [1.1, 0.8, 1.5] },
  { name: 'back-right', pos: [-1.3, 0.6, -1.3] },
];

export function renderComparison(original: MeshData, stylized: MeshData, title: string): string {
  const tile = 420;
  const canvas = document.createElement('canvas');
  canvas.width = tile * 2;
  canvas.height = tile * VIEWS.length + 70;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(tile, tile);
  renderer.setClearColor(0xf4f5f7);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  const meshes = [original, stylized].map((m) => new THREE.Mesh(buildGeometry(m), makeMaterial()));
  const box = new THREE.Box3().setFromObject(meshes[0]);
  const centre = box.getCenter(new THREE.Vector3());

  VIEWS.forEach((view, row) => {
    meshes.forEach((mesh, col) => {
      const scene = new THREE.Scene();
      addLights(scene);
      scene.add(mesh);
      camera.position.set(view.pos[0], view.pos[1], view.pos[2]).add(centre);
      camera.lookAt(centre);
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, col * tile, 40 + row * tile);
      scene.remove(mesh);
    });
  });
  ctx.fillStyle = '#222';
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('Original (mesh_2)', 12, 26);
  ctx.fillText('Stylized (mesh_3)', tile + 12, 26);
  ctx.font = '13px system-ui, sans-serif';
  ctx.fillStyle = '#555';
  ctx.fillText(title.slice(0, 110), 12, canvas.height - 12);
  meshes.forEach((m) => m.geometry.dispose());
  renderer.dispose();
  return canvas.toDataURL('image/png');
}
