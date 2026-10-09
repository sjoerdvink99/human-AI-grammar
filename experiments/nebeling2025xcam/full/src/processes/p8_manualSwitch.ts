import * as THREE from 'three';
import type { App } from '../app';
import type { CameraSelection } from '../types';
import { OPERATOR_LAYER } from '../scene/world';
import { gazeRaycaster } from './gaze';

/**
 * Process 8 — Manual multicamera switching.
 *   cameras* → [human select] → camera_choice (click a thumbnail / gizmo, or dwell on a gizmo with gaze)
 *   → [tool_1 translate] → producer_view_1
 */
export class ManualSwitching {
  dwellEnabled = true;
  dwellTime = 1.5;
  transition: 'cut' | 'fade' = 'cut';
  cameraChoice: CameraSelection | null = null;
  /** 0..1 progress of the current dwell, for the UI */
  dwell: { cameraId: string; progress: number } | null = null;
  private dwellStart = 0;
  private ring: THREE.Mesh;

  constructor(private app: App) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.34, 32, 1, 0, Math.PI * 2), new THREE.MeshBasicMaterial({ color: '#ff2a2a', side: THREE.DoubleSide, depthTest: false, transparent: true }));
    this.ring.layers.set(OPERATOR_LAYER);
    this.ring.renderOrder = 30;
    this.ring.visible = false;
    app.world.scene.add(this.ring);

    // click on a camera gizmo in the operator view
    const el = app.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => {
      if (app.mode !== 'navigate' || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
      const id = this.gizmoUnderGaze();
      if (id) this.select(id, 'click');
    });
  }

  private gizmoUnderGaze(): string | null {
    const ray = gazeRaycaster(this.app, [OPERATOR_LAYER]);
    if (!ray) return null;
    const hit = ray.intersectObjects(this.app.cameras.gizmos(), true)[0];
    return hit ? this.app.cameras.cameraIdOf(hit.object) : null;
  }

  /** [human select] → camera_choice, then [tool_1 translate] → producer_view_1 */
  select(cameraId: string, via: 'click' | 'dwell') {
    this.cameraChoice = { cameraId, reason: via };
    this.app.log(8, 'human select → camera_choice', `${this.app.cameras.get(cameraId)?.record.name} via ${via}`);
    this.app.views.cutTo(cameraId, `operator ${via}`, this.transition, 0.6);
  }

  update() {
    if (!this.dwellEnabled) {
      this.dwell = null;
      this.ring.visible = false;
      return;
    }
    const id = this.gizmoUnderGaze();
    const now = performance.now() / 1000;
    if (!id || id === this.app.views.programId) {
      this.dwell = null;
      this.ring.visible = false;
      return;
    }
    if (this.dwell?.cameraId !== id) {
      this.dwell = { cameraId: id, progress: 0 };
      this.dwellStart = now;
    }
    this.dwell.progress = Math.min(1, (now - this.dwellStart) / this.dwellTime);
    const g = this.app.cameras.get(id)!.gizmo;
    this.ring.visible = true;
    this.ring.position.copy(g.position);
    const eye = this.app.renderer.xr.isPresenting ? this.app.renderer.xr.getCamera() : this.app.operator;
    this.ring.quaternion.copy(eye.quaternion);
    this.ring.geometry.dispose();
    this.ring.geometry = new THREE.RingGeometry(0.28, 0.34, 32, 1, Math.PI / 2, Math.PI * 2 * this.dwell.progress);
    if (this.dwell.progress >= 1) {
      this.select(id, 'dwell');
      this.dwell = null;
      this.ring.visible = false;
    }
  }
}
