import * as THREE from 'three';
import type { App } from '../app';

const _ray = new THREE.Raycaster();

/**
 * The operator's gaze ray: the headset's forward direction in VR,
 * or the mouse pointer in the operator view on the desktop.
 */
export function gazeRaycaster(app: App, layers: number[] = [0]): THREE.Raycaster | null {
  _ray.layers.disableAll();
  for (const l of layers) _ray.layers.enable(l);
  if (app.renderer.xr.isPresenting) {
    const head = app.renderer.xr.getCamera();
    const pos = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(head.matrixWorld);
    _ray.set(pos, dir);
    return _ray;
  }
  if (!app.pointer) return null;
  _ray.setFromCamera(app.pointer, app.operator);
  return _ray;
}
