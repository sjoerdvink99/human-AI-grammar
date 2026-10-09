// Process 1, human specify: the operator's hand movements (hand_motion_1) and the foot-pedal
// mode (control_mode_1). The pointer over the AR scene stands in for the tracked hand; keyboard keys
// Z / X (or the on-screen pedals) stand in for the foot pedals.
import * as THREE from 'three';
import { v } from '../shared/math';
import { worldDirToRobot } from '../shared/anchor';
import type { ControlMode, HandMotion } from '../shared/types';

export const HAND_GAIN = {
  mmPerPx: 0.25,
  mmPerWheel: 0.03,
  depthKeyMmPerS: 15,
  radPerPx: 0.006,
  radPerWheel: 0.002,
};

export class HandTracker {
  private pending: HandMotion = { dx: 0, dy: 0, dz: 0, drx: 0, dry: 0, drz: 0, t: 0 };
  private keys = new Set<string>();
  private latched: { translate: boolean; rotate: boolean } = { translate: false, rotate: false };
  private lastX: number | null = null;
  private lastY: number | null = null;
  onModeChange: (m: ControlMode) => void = () => {};
  private mode: ControlMode = 'idle';

  constructor(private el: HTMLElement, private camera: THREE.Camera) {
    el.addEventListener('pointermove', (e) => this.onMove(e));
    el.addEventListener('pointerleave', () => { this.lastX = this.lastY = null; });
    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'checkbox') return;
      this.keys.add(e.key.toLowerCase());
      this.updateMode();
    });
    window.addEventListener('keyup', (e) => { this.keys.delete(e.key.toLowerCase()); this.updateMode(); });
    window.addEventListener('blur', () => { this.keys.clear(); this.updateMode(); });
  }

  /** On-screen pedal: click toggles a latch. */
  toggleLatch(pedal: 'translate' | 'rotate') {
    const next = !this.latched[pedal];
    this.latched = { translate: false, rotate: false };
    this.latched[pedal] = next;
    this.updateMode();
  }

  get controlMode(): ControlMode { return this.mode; }

  private updateMode() {
    const translate = this.keys.has('z') || this.latched.translate;
    const rotate = this.keys.has('x') || this.latched.rotate;
    const m: ControlMode = translate && !rotate ? 'translate' : rotate && !translate ? 'rotate' : 'idle';
    if (m !== this.mode) { this.mode = m; this.onModeChange(m); }
  }

  /** Horizontal camera right / forward directions, expressed in the robot frame. */
  private viewAxes() {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    right.y = 0; fwd.y = 0; right.normalize(); fwd.normalize();
    return {
      right: worldDirToRobot(v(right.x, right.y, right.z)),
      fwd: worldDirToRobot(v(fwd.x, fwd.y, fwd.z)),
    };
  }

  private onMove(e: PointerEvent) {
    if (this.lastX === null || this.lastY === null) { this.lastX = e.clientX; this.lastY = e.clientY; return; }
    const dxp = e.clientX - this.lastX;
    const dyp = e.clientY - this.lastY;
    this.lastX = e.clientX; this.lastY = e.clientY;
    if (e.buttons & 2) return; // right-drag moves the head, not the hand
    const { right, fwd } = this.viewAxes();
    const p = this.pending;
    if (this.mode === 'translate') {
      p.dx += (right.x * dxp - fwd.x * dyp) * HAND_GAIN.mmPerPx;
      p.dy += (right.y * dxp - fwd.y * dyp) * HAND_GAIN.mmPerPx;
    } else if (this.mode === 'rotate') {
      // the probe handle follows the hand while the tip stays in place
      p.drx += (fwd.x * dxp + right.x * dyp) * HAND_GAIN.radPerPx;
      p.dry += (fwd.y * dxp + right.y * dyp) * HAND_GAIN.radPerPx;
    }
  }

  private onWheel(e: WheelEvent) {
    if (this.mode === 'idle') return;
    e.preventDefault();
    if (this.mode === 'translate') this.pending.dz -= e.deltaY * HAND_GAIN.mmPerWheel;
    else this.pending.drz += e.deltaY * HAND_GAIN.radPerWheel;
  }

  /** Collect the hand motion accumulated since the last call. */
  take(dt: number): HandMotion {
    if (this.mode === 'translate') {
      if (this.keys.has('r')) this.pending.dz += HAND_GAIN.depthKeyMmPerS * dt;
      if (this.keys.has('f')) this.pending.dz -= HAND_GAIN.depthKeyMmPerS * dt;
    }
    const m = { ...this.pending, t: performance.now() };
    this.pending = { dx: 0, dy: 0, dz: 0, drx: 0, dry: 0, drz: 0, t: 0 };
    return m;
  }
}

export const isZeroMotion = (m: HandMotion) =>
  m.dx === 0 && m.dy === 0 && m.dz === 0 && m.drx === 0 && m.dry === 0 && m.drz === 0;
