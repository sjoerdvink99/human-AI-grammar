import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { App } from '../app';
import type { ManualControls } from '../types';

/**
 * Process 1 — Manual camera control.
 *   [human specify] → manual_controls (keyboard / mouse on the Preview, gizmo drag, sliders, VR controllers)
 *   [tool_1 modify] → camera_2 (CameraRig.applyManualControls + per-frame stabilization/smoothing)
 *   [tool_1 translate] → view_1 (Views.preview)
 */
export class ManualControl {
  private keys = new Set<string>();
  readonly gizmo: TransformControls;
  private proxy = new THREE.Object3D();
  private dragging = false;
  /** last manual_controls, for display */
  last: ManualControls | null = null;
  speed = 2; // m/s
  turnRate = 1.2; // rad/s

  constructor(private app: App, previewEl: HTMLCanvasElement) {
    // keyboard: active when the Preview has focus
    previewEl.tabIndex = 0;
    previewEl.addEventListener('keydown', (e) => {
      this.keys.add(e.key.toLowerCase());
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) e.preventDefault();
    });
    previewEl.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    previewEl.addEventListener('blur', () => this.keys.clear());

    // mouse drag on the Preview = pan/tilt, wheel = zoom
    let last: { x: number; y: number } | null = null;
    previewEl.addEventListener('pointerdown', (e) => {
      previewEl.focus();
      previewEl.setPointerCapture(e.pointerId);
      last = { x: e.clientX, y: e.clientY };
    });
    previewEl.addEventListener('pointermove', (e) => {
      if (!last) return;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      last = { x: e.clientX, y: e.clientY };
      const k = 0.004 / this.app.cameras.operated.record.zoom;
      this.specify({ source: 'mouse', rotate: { yaw: -dx * k, pitch: -dy * k, roll: 0 } });
    });
    previewEl.addEventListener('pointerup', () => (last = null));
    previewEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.specify({ source: 'mouse', zoomFactor: Math.exp(-e.deltaY * 0.0015) });
    }, { passive: false });

    // direct manipulation of the camera gizmo in the operator view
    this.gizmo = new TransformControls(app.operator, app.renderer.domElement);
    this.gizmo.setSpace('world');
    this.gizmo.size = 0.8;
    app.world.scene.add(this.proxy);
    const helper = this.gizmo.getHelper();
    helper.traverse((o) => o.layers.set(1));
    app.world.scene.add(helper);
    this.gizmo.addEventListener('dragging-changed', (e) => {
      this.dragging = (e as unknown as { value: boolean }).value;
    });
    this.gizmo.addEventListener('objectChange', () => {
      const p = this.proxy;
      const euler = new THREE.Euler().setFromQuaternion(p.quaternion, 'YXZ');
      this.specify({ source: 'gizmo', pose: { position: { x: p.position.x, y: p.position.y, z: p.position.z }, yaw: euler.y, pitch: euler.x, roll: euler.z } });
    });
    window.addEventListener('keydown', (e) => {
      if (this.app.mode !== 'move-camera' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'g') this.gizmo.setMode('translate');
      if (e.key === 'r') this.gizmo.setMode('rotate');
    });
  }

  get isDragging() {
    return this.dragging;
  }

  /** [human specify] → manual_controls, immediately handed to [tool_1 modify]. */
  specify(mc: ManualControls) {
    this.last = mc;
    const now = performance.now();
    if (mc.source !== this.lastLogged.source || now - this.lastLogged.t > 1500) {
      this.app.log(1, 'human specify → manual_controls', mc.source);
      this.app.log(1, 'tool_1 modify → camera_2', this.app.cameras.operated.record.name);
    }
    this.lastLogged = { source: mc.source, t: now };
    this.app.cameras.operated.applyManualControls(mc);
  }
  private lastLogged = { source: '', t: 0 };

  /** Attach/detach the gizmo depending on the interaction mode. */
  syncGizmo() {
    const rig = this.app.cameras.operated;
    if (this.app.mode === 'move-camera') {
      if (!this.dragging) {
        this.proxy.position.copy(rig.three.position);
        this.proxy.quaternion.copy(rig.three.quaternion);
      }
      if (this.gizmo.object !== this.proxy) this.gizmo.attach(this.proxy);
    } else if (this.gizmo.object) this.gizmo.detach();
  }

  update(dt: number) {
    this.syncGizmo();
    if (!this.keys.size) return;
    if (![...this.keys].some((k) => 'wasdeqzx,.'.includes(k) || k.startsWith('arrow'))) return;
    const k = this.keys;
    const m = { x: 0, y: 0, z: 0 };
    if (k.has('w')) m.z += 1;
    if (k.has('s')) m.z -= 1;
    if (k.has('d')) m.x += 1;
    if (k.has('a')) m.x -= 1;
    if (k.has('e')) m.y += 1;
    if (k.has('q')) m.y -= 1;
    const r = { yaw: 0, pitch: 0, roll: 0 };
    if (k.has('arrowleft')) r.yaw += 1;
    if (k.has('arrowright')) r.yaw -= 1;
    if (k.has('arrowup')) r.pitch += 1;
    if (k.has('arrowdown')) r.pitch -= 1;
    if (k.has(',')) r.roll += 1;
    if (k.has('.')) r.roll -= 1;
    const s = this.speed * dt * (k.has('shift') ? 3 : 1);
    const t = this.turnRate * dt;
    const zoom = k.has('z') ? Math.exp(dt * 0.8) : k.has('x') ? Math.exp(-dt * 0.8) : undefined;
    this.specify({
      source: 'keyboard',
      move: { x: m.x * s, y: m.y * s, z: m.z * s },
      rotate: { yaw: r.yaw * t, pitch: r.pitch * t, roll: r.roll * t },
      zoomFactor: zoom,
    });
  }
}
