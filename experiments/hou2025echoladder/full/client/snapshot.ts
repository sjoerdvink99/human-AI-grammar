// Offscreen renderer used by deterministic tool steps that turn 3D content into images:
// assets -> thumbnails (process 1, also asset_previews in process 8) and scene -> scene_view (processes 2, 5).
import * as THREE from 'three';
import type { AssetDef } from '../shared/assets';
import { buildAsset, disposeObject } from './assetBuilder';

let renderer: THREE.WebGLRenderer | null = null;
function offscreen(w: number, h: number) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  return renderer;
}

export function renderToCanvas(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number): HTMLCanvasElement {
  const r = offscreen(w, h);
  r.render(scene, camera);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(r.domElement, 0, 0);
  return c;
}

const thumbCache = new Map<string, string>();

/** [tool translate] asset -> thumbnail: a 3/4 view of one model on a neutral background. */
export function renderThumbnail(def: AssetDef, size = 256): string {
  const key = `${def.id}:${size}`;
  if (thumbCache.has(key)) return thumbCache.get(key)!;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e8e8e8');
  scene.add(new THREE.HemisphereLight('#ffffff', '#888888', 1.6));
  const dl = new THREE.DirectionalLight('#ffffff', 1.8);
  dl.position.set(2, 4, 3);
  scene.add(dl);
  const obj = buildAsset(def, def.defaultColor, 'matte');
  scene.add(obj);
  const box = new THREE.Box3().setFromObject(obj);
  const center = box.getCenter(new THREE.Vector3());
  const radius = box.getSize(new THREE.Vector3()).length() / 2;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  const dir = new THREE.Vector3(0.8, 0.6, 1).normalize();
  cam.position.copy(center).addScaledVector(dir, (radius / Math.sin((35 / 2) * (Math.PI / 180))) * 1.05);
  cam.lookAt(center);
  const url = renderToCanvas(scene, cam, size, size).toDataURL('image/png');
  disposeObject(obj);
  thumbCache.set(key, url);
  return url;
}
