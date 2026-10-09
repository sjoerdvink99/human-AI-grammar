import * as THREE from 'three';
import type { App } from '../app';
import { VIEW_ASPECT } from '../camera/cameras';
import { aimAngles, fitDistance } from '../camera/math';

/** viewfinder_gesture — a two-handed frame marking a region (rectangle in the operator's normalized device coordinates). */
export interface ViewfinderGesture {
  rect: { x0: number; y0: number; x1: number; y1: number };
  from: 'hands' | 'controllers' | 'mouse';
}

/** tool_1 select (pure): ids whose projected point lies inside the frame and in front of the eye. */
export function selectInFrame(points: { id: string; ndc: { x: number; y: number; z: number } }[], rect: ViewfinderGesture['rect']): string[] {
  const x0 = Math.min(rect.x0, rect.x1), x1 = Math.max(rect.x0, rect.x1);
  const y0 = Math.min(rect.y0, rect.y1), y1 = Math.max(rect.y0, rect.y1);
  return points.filter((p) => p.ndc.z > -1 && p.ndc.z < 1 && p.ndc.x >= x0 && p.ndc.x <= x1 && p.ndc.y >= y0 && p.ndc.y <= y1).map((p) => p.id);
}

/**
 * Process 3 — Gesture-based viewfinding.
 *   [human specify] → viewfinder_gesture (two-hand thumb/index frame in VR; both triggers; Shift-drag on desktop)
 *   [tool_1 select] → gesture_targets
 *   [tool_1 modify] → camera_4 (move + aim to frame the targets)
 *   [tool_1 translate] → view_3
 */
export class Viewfinder {
  method: 'dolly' | 'zoom' = 'dolly';
  lastGesture: ViewfinderGesture | null = null;
  /** gesture_targets */
  targets: string[] = [];
  private overlay: HTMLDivElement;
  private dragStart: { x: number; y: number } | null = null;
  // hand-gesture detection state
  private holdSince = 0;
  private holdRef: THREE.Vector3[] | null = null;
  private armed = true;

  constructor(private app: App) {
    this.overlay = document.createElement('div');
    this.overlay.className = 'viewfinder-rect';
    app.viewport.appendChild(this.overlay);
    const el = app.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      if (!(app.mode === 'viewfinder' || (app.mode === 'navigate' && e.shiftKey))) return;
      e.stopImmediatePropagation();
      this.dragStart = { x: e.offsetX, y: e.offsetY };
      el.setPointerCapture(e.pointerId);
      this.drawOverlay(e.offsetX, e.offsetY);
    }, { capture: true });
    el.addEventListener('pointermove', (e) => {
      if (this.dragStart) this.drawOverlay(e.offsetX, e.offsetY);
    });
    el.addEventListener('pointerup', (e) => {
      if (!this.dragStart) return;
      const w = el.clientWidth, h = el.clientHeight;
      const s = this.dragStart;
      this.dragStart = null;
      this.overlay.style.display = 'none';
      if (Math.abs(e.offsetX - s.x) < 8 || Math.abs(e.offsetY - s.y) < 8) return;
      const ndc = (x: number, y: number) => ({ x: (x / w) * 2 - 1, y: -(y / h) * 2 + 1 });
      const a = ndc(s.x, s.y), b = ndc(e.offsetX, e.offsetY);
      this.specify({ rect: { x0: a.x, y0: a.y, x1: b.x, y1: b.y }, from: 'mouse' }, app.operator);
    });
  }

  private drawOverlay(x: number, y: number) {
    const s = this.dragStart!;
    Object.assign(this.overlay.style, {
      display: 'block',
      left: `${Math.min(s.x, x)}px`,
      top: `${Math.min(s.y, y)}px`,
      width: `${Math.abs(x - s.x)}px`,
      height: `${Math.abs(y - s.y)}px`,
    });
  }

  /** [human specify] → viewfinder_gesture, then select and modify. */
  specify(g: ViewfinderGesture, eye: THREE.Camera) {
    this.lastGesture = g;
    this.app.log(3, 'human specify → viewfinder_gesture', `${g.from} frame`);
    this.targets = this.select(g, eye);
    this.app.log(3, 'tool_1 select → gesture_targets', this.targets.map((id) => this.app.world.objects.get(id)!.info.name).join(', ') || 'none');
    if (this.targets.length) this.modify(this.targets, eye);
  }

  /** [tool_1 select] → gesture_targets */
  select(g: ViewfinderGesture, eye: THREE.Camera): string[] {
    eye.updateMatrixWorld();
    const pts = [...this.app.world.objects.values()].map((o) => {
      const p = this.app.world.aimPoint(o.info.id)!.project(eye);
      return { id: o.info.id, ndc: { x: p.x, y: p.y, z: p.z } };
    });
    return selectInFrame(pts, g.rect);
  }

  /** [tool_1 modify] → camera_4: frame the bounding sphere of the targets. */
  modify(ids: string[], eye: THREE.Camera) {
    const world = this.app.world;
    const box = new THREE.Box3();
    for (const id of ids) {
      const o = world.objects.get(id)!;
      const b = new THREE.Box3().setFromObject(o.object);
      // ignore huge/invalid boxes from sprites
      if (b.isEmpty()) b.setFromCenterAndSize(world.aimPoint(id)!, new THREE.Vector3(o.radius, o.radius, o.radius).multiplyScalar(2));
      box.union(b);
    }
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const rig = this.app.cameras.operated;
    const c = rig.record;
    if (this.method === 'dolly') {
      const eyePos = new THREE.Vector3().setFromMatrixPosition(eye.matrixWorld);
      const dir = sphere.center.clone().sub(eyePos).setY(0).normalize();
      if (dir.lengthSq() < 0.5) dir.set(0, 0, -1);
      const dist = fitDistance(sphere.radius, c.fov / c.zoom, VIEW_ASPECT);
      const pos = sphere.center.clone().addScaledVector(dir, -dist);
      pos.y = Math.max(0.3, sphere.center.y + dist * 0.25);
      rig.desired.position.copy(pos);
    } else {
      const d = rig.desired.position.distanceTo(sphere.center);
      const vfov = 2 * Math.asin(Math.min(1, (sphere.radius * 1.15) / d));
      c.zoom = Math.min(8, Math.max(1, c.fov / ((vfov * 180) / Math.PI)));
    }
    if (ids.length === 1) rig.setTarget(ids[0], 'gesture');
    else {
      rig.setTarget(null, null);
      const a = aimAngles(rig.desired.position, sphere.center);
      rig.desired.yaw = a.yaw;
      rig.desired.pitch = a.pitch;
    }
    c.focusDistance = rig.desired.position.distanceTo(sphere.center);
    this.app.log(3, 'tool_1 modify → camera_4', `${this.method} to frame ${ids.length} object(s)`);
  }

  /** VR: detect a two-handed frame (thumb + index of both hands spread, held still for 0.6 s). */
  updateHands() {
    const xr = this.app.renderer.xr;
    if (!xr.isPresenting) return;
    const tips: THREE.Vector3[] = [];
    let open = 0;
    for (let i = 0; i < 2; i++) {
      const hand = xr.getHand(i) as unknown as { joints: Record<string, THREE.Object3D | undefined> };
      const thumb = hand.joints?.['thumb-tip'], index = hand.joints?.['index-finger-tip'];
      if (!thumb || !index || !thumb.visible) return this.reset();
      const a = thumb.getWorldPosition(new THREE.Vector3()), b = index.getWorldPosition(new THREE.Vector3());
      if (a.distanceTo(b) > 0.06) open++;
      if (a.distanceTo(b) < 0.03) this.armed = true;
      tips.push(a, b);
    }
    const handGap = tips[1].distanceTo(tips[3]);
    if (open < 2 || handGap < 0.15) return this.reset();
    const now = performance.now() / 1000;
    if (!this.holdRef || tips.some((t, i) => t.distanceTo(this.holdRef![i]) > 0.025)) {
      this.holdRef = tips.map((t) => t.clone());
      this.holdSince = now;
      return;
    }
    if (this.armed && now - this.holdSince > 0.6) {
      this.armed = false;
      this.frameFromPoints(tips, 'hands');
    }
  }

  private reset() {
    this.holdRef = null;
  }

  /** Build a frame rectangle from world points (finger tips or controllers) projected into the head view. */
  frameFromPoints(points: THREE.Vector3[], from: ViewfinderGesture['from']) {
    const xrCam = this.app.renderer.xr.getCamera();
    const eye = (xrCam.cameras?.[0] ?? xrCam) as THREE.Camera;
    eye.updateMatrixWorld();
    const ndc = points.map((p) => p.clone().project(eye));
    const xs = ndc.map((p) => p.x), ys = ndc.map((p) => p.y);
    this.specify({ rect: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }, from }, eye);
  }
}
