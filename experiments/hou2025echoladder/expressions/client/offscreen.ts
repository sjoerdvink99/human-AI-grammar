// Offscreen rendering used by [tool translate] steps:
// assets → thumbnails (process 1) and scene → scene_view (processes 2 and 5).
import * as THREE from 'three';
import { ASSETS, getAsset, assetBBoxSize } from '../shared/assets';
import type { Asset, Scene } from '../shared/types';
import { buildAssetGroup } from './assetMesh';

let renderer: THREE.WebGLRenderer | null = null;
function getRenderer(w: number, h: number) {
  if (!renderer) {
    renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.shadowMap.enabled = true;
  }
  renderer.setSize(w, h, false);
  return renderer;
}

function lights(scene: THREE.Scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x666677, 1.6));
  const sun = new THREE.DirectionalLight(0xffffff, 2.2);
  sun.position.set(4, 8, 6);
  sun.castShadow = true;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -12;
  sun.shadow.camera.right = sun.shadow.camera.top = 12;
  scene.add(sun);
}

/** [tool translate] asset → thumbnail (PNG data URL) */
export function renderThumbnail(asset: Asset, size = 256): string {
  const r = getRenderer(size, size);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#e9ecf1');
  lights(scene);
  scene.add(buildAssetGroup(asset));
  const [w, h, d] = assetBBoxSize(asset);
  const radius = Math.max(w, h, d) * 0.9 + 0.1;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  cam.position.set(radius * 1.6, h / 2 + radius * 1.1, radius * 2.2);
  cam.lookAt(0, h / 2, 0);
  r.render(scene, cam);
  return r.domElement.toDataURL('image/png');
}

export function renderThumbnails(ids?: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of ASSETS) if (!ids || ids.includes(a.id)) out[a.id] = renderThumbnail(a);
  return out;
}

/** [tool translate] scene → scene_view: fixed overview camera so the model's spatial conventions hold. */
export function captureSceneView(sceneData: Scene): string {
  const r = getRenderer(768, 512);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe6ee');
  lights(scene);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: '#c9c3b8' }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  scene.add(new THREE.GridHelper(20, 20, 0x888888, 0xaaaaaa));
  scene.add(new THREE.AxesHelper(1.5)); // red = +x, blue = +z
  for (const o of sceneData.objects) {
    const asset = getAsset(o.assetId);
    if (!asset) continue;
    const g = buildAssetGroup(asset, o.color);
    g.position.set(...o.position);
    g.rotation.y = THREE.MathUtils.degToRad(o.rotationY);
    g.scale.setScalar(o.scale);
    scene.add(g);
  }
  const cam = new THREE.PerspectiveCamera(50, 768 / 512, 0.1, 100);
  cam.position.set(0, 9, 11);
  cam.lookAt(0, 0, 0);
  r.render(scene, cam);
  return r.domElement.toDataURL('image/png');
}
