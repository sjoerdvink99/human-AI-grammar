import * as THREE from 'three';
import type { App } from '../app';
import { OPERATOR_LAYER } from '../scene/world';
import { aimAngles, ease } from '../camera/math';

/** Position along a Catmull-Rom track at normalized arc length u (0..1). */
export function trackPoint(points: THREE.Vector3[], u: number, out = new THREE.Vector3()) {
  if (points.length === 1) return out.copy(points[0]);
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  return curve.getPointAt(Math.min(1, Math.max(0, u)), out);
}

/**
 * Process 5 — Camera motion along a virtual track.
 *   [human specify] → camera_path (click surfaces in Track mode; right trigger in VR)
 *   [tool_1 execute] → camera_6 (move along the track with easing)
 *   [tool_1 translate] → view_5
 */
export class TrackMotion {
  /** camera_path */
  points: THREE.Vector3[] = [];
  duration = 8;
  smoothing = 0.7;
  lookMode: 'path' | 'target' | 'fixed' = 'path';
  loop = false;
  /** height above the clicked surface for desktop-drawn points */
  heightOffset = 1.5;
  private run: { t: number; curve: THREE.CatmullRomCurve3 } | null = null;
  private line: THREE.Line;
  private markers = new THREE.Group();
  private progressMarker: THREE.Mesh;
  onRunChange: (running: boolean) => void = () => {};
  onUpdate: () => void = () => {};

  constructor(private app: App) {
    this.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#ffd400' }));
    this.line.layers.set(OPERATOR_LAYER);
    this.markers.layers.set(OPERATOR_LAYER);
    this.progressMarker = new THREE.Mesh(new THREE.SphereGeometry(0.08), new THREE.MeshBasicMaterial({ color: '#ff8800' }));
    this.progressMarker.layers.set(OPERATOR_LAYER);
    this.progressMarker.visible = false;
    app.world.scene.add(this.line, this.markers, this.progressMarker);

    const el = app.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => {
      if (app.mode !== 'track' || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || !app.pointer) return;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(app.pointer, app.operator);
      const hit = ray.intersectObjects([app.world.environment, ...app.world.pickables()], true)[0];
      if (hit) this.addPoint(hit.point.clone().add(new THREE.Vector3(0, this.heightOffset, 0)));
    });
  }

  get running() {
    return !!this.run;
  }

  /** [human specify] → camera_path */
  addPoint(p: THREE.Vector3) {
    this.points.push(p);
    this.app.log(5, 'human specify → camera_path', `point ${this.points.length} (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`);
    this.redraw();
  }

  undo() {
    this.points.pop();
    this.redraw();
  }

  clear() {
    this.stop();
    this.points = [];
    this.redraw();
  }

  private redraw() {
    this.markers.clear();
    for (const p of this.points) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.06), new THREE.MeshBasicMaterial({ color: '#ffd400' }));
      m.position.copy(p);
      m.layers.set(OPERATOR_LAYER);
      this.markers.add(m);
    }
    const pts = this.points.length >= 2 ? new THREE.CatmullRomCurve3(this.points, false, 'centripetal').getSpacedPoints(100) : this.points;
    this.line.geometry.dispose();
    this.line.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    this.onUpdate();
  }

  /** [tool_1 execute] → camera_6 */
  start() {
    if (this.points.length < 2) return;
    const rig = this.app.cameras.operated;
    this.run = { t: 0, curve: new THREE.CatmullRomCurve3(this.points, false, 'centripetal') };
    rig.pathDriven = true;
    if (this.lookMode !== 'target' && rig.record.targetId) rig.setTarget(null, null);
    this.app.log(5, 'tool_1 execute → camera_6', `${this.points.length} points, ${this.duration}s`);
    this.onRunChange(true);
  }

  stop() {
    if (!this.run) return;
    this.run = null;
    this.app.cameras.operated.pathDriven = false;
    this.progressMarker.visible = false;
    this.onRunChange(false);
  }

  update(dt: number) {
    if (!this.run) return;
    const rig = this.app.cameras.operated;
    this.run.t += dt;
    let k = this.run.t / this.duration;
    if (k >= 1) {
      if (this.loop) {
        this.run.t = 0;
        k = 0;
      } else k = 1;
    }
    const u = ease(k, this.smoothing);
    const pos = this.run.curve.getPointAt(u);
    rig.desired.position.copy(pos);
    this.progressMarker.visible = true;
    this.progressMarker.position.copy(pos);
    if (this.lookMode === 'path') {
      const ahead = this.run.curve.getPointAt(Math.min(1, u + 0.02));
      if (ahead.distanceTo(pos) > 1e-3) {
        const a = aimAngles(pos, ahead);
        rig.desired.yaw = a.yaw;
        rig.desired.pitch = a.pitch * 0.5;
      }
    }
    if (k >= 1 && !this.loop) this.stop();
  }
}
