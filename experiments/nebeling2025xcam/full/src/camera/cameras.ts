import * as THREE from 'three';
import type { ManualControls, TargetSource, VCamera } from '../types';
import { OPERATOR_LAYER, type World } from '../scene/world';
import { aimAngles, applyLocks, clamp, filterAlpha, lerpAngle, localMoveToWorld } from './math';

export const VIEW_ASPECT = 16 / 9;

export function makeCamera(partial: Partial<VCamera> & Pick<VCamera, 'id' | 'name' | 'color'>): VCamera {
  return {
    kind: 'standard',
    position: { x: 0, y: 1.6, z: 8 },
    yaw: 0,
    pitch: 0,
    roll: 0,
    fov: 50,
    zoom: 1,
    focusDistance: 8,
    aperture: 3,
    targetId: null,
    targetSource: null,
    targetChangedAt: 0,
    stabilization: 0.4,
    smoothing: 0.3,
    locks: { x: false, y: false, z: false, yaw: false, pitch: false, roll: true },
    ...partial,
  };
}

interface Pose {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
}

const poseOf = (c: VCamera): Pose => ({ position: new THREE.Vector3(c.position.x, c.position.y, c.position.z), yaw: c.yaw, pitch: c.pitch, roll: c.roll });

/** A virtual camera: its record (camera_n), its three.js camera, and its operator-only gizmo. */
export class CameraRig {
  readonly three: THREE.PerspectiveCamera;
  readonly gizmo = new THREE.Group();
  /** pose requested by inputs (manual controls, targeting, tracks) */
  readonly desired: Pose;
  /** pose after the stabilization filter */
  private stabilized: Pose;
  /** while true a track run (process 5) drives the pose directly */
  pathDriven = false;
  private tally: THREE.Mesh;
  private label: THREE.Sprite;

  constructor(public record: VCamera) {
    this.three = new THREE.PerspectiveCamera(record.fov / record.zoom, VIEW_ASPECT, 0.05, 200);
    this.three.rotation.order = 'YXZ';
    this.three.layers.set(0);
    this.desired = poseOf(record);
    this.stabilized = poseOf(record);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.32), new THREE.MeshStandardMaterial({ color: '#222' }));
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.16, 16), new THREE.MeshStandardMaterial({ color: record.color }));
    lens.rotation.x = Math.PI / 2;
    lens.position.z = -0.22;
    this.tally = new THREE.Mesh(new THREE.SphereGeometry(0.035), new THREE.MeshBasicMaterial({ color: '#444' }));
    this.tally.position.set(0, 0.12, 0.05);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.35, 0.8, 4, 1, true),
      new THREE.MeshBasicMaterial({ color: record.color, wireframe: true, transparent: true, opacity: 0.5 }),
    );
    cone.rotation.x = Math.PI / 2;
    cone.rotation.y = Math.PI / 4;
    cone.position.z = -0.7;
    this.label = makeTag(record.name, record.color);
    this.label.position.y = 0.3;
    this.gizmo.add(body, lens, this.tally, cone, this.label);
    this.gizmo.traverse((o) => {
      o.layers.set(OPERATOR_LAYER);
      o.userData.cameraId = record.id;
    });
    this.gizmo.rotation.order = 'YXZ';
    this.syncThree();
  }

  setTally(state: 'program' | 'operated' | 'both' | 'none') {
    const color = state === 'program' || state === 'both' ? '#ff2a2a' : state === 'operated' ? '#3fa9ff' : '#444';
    (this.tally.material as THREE.MeshBasicMaterial).color.set(color);
  }

  /** Jump without smoothing (used by calibration and resets). */
  snap(pose: { position: THREE.Vector3; yaw: number; pitch: number; roll: number }) {
    for (const p of [this.desired, this.stabilized]) {
      p.position.copy(pose.position);
      p.yaw = pose.yaw;
      p.pitch = pose.pitch;
      p.roll = pose.roll;
    }
    Object.assign(this.record, { position: { ...pose.position }, yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
    this.syncThree();
  }

  setTarget(id: string | null, source: TargetSource | null) {
    if (this.record.targetId !== id) this.record.targetChangedAt = performance.now() / 1000;
    this.record.targetId = id;
    this.record.targetSource = id ? source : null;
  }

  /**
   * tool_1 modify (process 1): manual_controls → camera_2.
   * Axis locks remove locked components; stabilization/smoothing are applied per frame in update().
   */
  applyManualControls(mc: ManualControls) {
    const c = this.record;
    const { move, rotate } = applyLocks(mc.move, mc.rotate, c.locks);
    if (move) {
      const w = localMoveToWorld(move, this.desired.yaw);
      this.desired.position.x += w.x;
      this.desired.position.y += w.y;
      this.desired.position.z += w.z;
    }
    if (rotate && (rotate.yaw || rotate.pitch || rotate.roll)) {
      // a manual rotation takes over from automatic targeting
      if (c.targetId) this.setTarget(null, null);
      this.desired.yaw += rotate.yaw;
      this.desired.pitch = clamp(this.desired.pitch + rotate.pitch, -1.5, 1.5);
      this.desired.roll += rotate.roll;
    }
    if (mc.pose) {
      const p = mc.pose;
      if (!c.locks.x) this.desired.position.x = p.position.x;
      if (!c.locks.y) this.desired.position.y = p.position.y;
      if (!c.locks.z) this.desired.position.z = p.position.z;
      if (!c.targetId) {
        if (!c.locks.yaw) this.desired.yaw = p.yaw;
        if (!c.locks.pitch) this.desired.pitch = p.pitch;
      }
      if (!c.locks.roll) this.desired.roll = p.roll;
    }
    if (c.locks.roll) this.desired.roll = 0;
    if (mc.fovDelta) c.fov = clamp(c.fov + mc.fovDelta, 10, 110);
    if (mc.fov !== undefined) c.fov = clamp(mc.fov, 10, 110);
    if (mc.zoomFactor) c.zoom = clamp(c.zoom * mc.zoomFactor, 1, 8);
    if (mc.zoom !== undefined) c.zoom = clamp(mc.zoom, 1, 8);
  }

  /** Per-frame update: targeting aim, stabilization filter, smoothing, then sync the three.js camera. */
  update(dt: number, world: World) {
    const c = this.record;
    if (c.targetId) {
      const p = world.aimPoint(c.targetId);
      if (!p) this.setTarget(null, null);
      else {
        const a = aimAngles(this.desired.position, p);
        this.desired.yaw = a.yaw;
        this.desired.pitch = a.pitch;
        // keep the tracked object in focus (gaze autofocus overrides this for the operated camera)
        c.focusDistance += (this.three.position.distanceTo(p) - c.focusDistance) * Math.min(1, dt * 8);
      }
    }
    if (this.pathDriven) {
      this.stabilized = { position: this.desired.position.clone(), yaw: this.desired.yaw, pitch: this.desired.pitch, roll: this.desired.roll };
    } else {
      const ks = filterAlpha(c.stabilization, dt, 60, 4);
      this.stabilized.position.lerp(this.desired.position, ks);
      this.stabilized.yaw = lerpAngle(this.stabilized.yaw, this.desired.yaw, ks);
      this.stabilized.pitch += (this.desired.pitch - this.stabilized.pitch) * ks;
      this.stabilized.roll += (this.desired.roll - this.stabilized.roll) * ks;
    }
    const km = this.pathDriven ? 1 : filterAlpha(c.smoothing, dt, 60, 1.2);
    c.position = {
      x: c.position.x + (this.stabilized.position.x - c.position.x) * km,
      y: c.position.y + (this.stabilized.position.y - c.position.y) * km,
      z: c.position.z + (this.stabilized.position.z - c.position.z) * km,
    };
    c.yaw = lerpAngle(c.yaw, this.stabilized.yaw, km);
    c.pitch += (this.stabilized.pitch - c.pitch) * km;
    c.roll += (this.stabilized.roll - c.roll) * km;
    this.syncThree();
  }

  /** Copy the record into the three.js camera and the gizmo. */
  syncThree() {
    const c = this.record;
    this.three.position.set(c.position.x, c.position.y, c.position.z);
    this.three.rotation.set(c.pitch, c.yaw, c.roll, 'YXZ');
    const fov = c.fov / c.zoom;
    if (Math.abs(this.three.fov - fov) > 1e-4) {
      this.three.fov = fov;
      this.three.updateProjectionMatrix();
    }
    this.three.updateMatrixWorld();
    this.gizmo.position.copy(this.three.position);
    this.gizmo.rotation.copy(this.three.rotation);
  }
}

function makeTag(text: string, color: string) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 56;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(2, 2, 252, 52, 10);
  g.fill();
  g.fillStyle = '#fff';
  g.font = '700 30px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 128, 29);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(0.6, 0.13, 1);
  s.renderOrder = 11;
  return s;
}

/** cameras — the set of virtual cameras in the production. */
export class CameraSet {
  readonly rigs = new Map<string, CameraRig>();
  operatedId = 'cam_main';
  private listeners = new Set<() => void>();

  constructor(private world: World) {
    const defaults: VCamera[] = [
      makeCamera({ id: 'cam_main', name: 'Cam 1 · Main', color: '#3fa9ff', position: { x: 0, y: 1.7, z: 9 }, yaw: 0, pitch: -0.08 }),
      makeCamera({ id: 'cam_meeting', name: 'Cam 2 · Meeting', color: '#e67e22', position: { x: -8, y: 2.2, z: 3.2 }, yaw: 0, pitch: -0.3, fov: 55 }),
      makeCamera({ id: 'cam_sports_e', name: 'Cam 3 · Court E', color: '#d63031', position: { x: 17, y: 3, z: 3 }, fov: 45 }),
      makeCamera({ id: 'cam_sports_w', name: 'Cam 4 · Court W', color: '#0984e3', position: { x: 1.5, y: 3, z: -5 }, fov: 45 }),
      makeCamera({ id: 'cam_over', name: 'Cam 5 · Overhead', color: '#6c5ce7', position: { x: 9, y: 11, z: 9 }, fov: 50 }),
    ];
    const aim = (c: VCamera, x: number, y: number, z: number) => Object.assign(c, aimAngles(c.position, { x, y, z }));
    aim(defaults[2], 9, 1, -1);
    aim(defaults[3], 9, 1, -1);
    aim(defaults[4], 9, 0, -1);
    aim(defaults[1], -8, 1, -1);
    for (const c of defaults) this.add(c);
  }

  add(record: VCamera) {
    const rig = new CameraRig(record);
    this.rigs.set(record.id, rig);
    this.world.scene.add(rig.gizmo);
    this.changed();
    return rig;
  }

  get(id: string) {
    return this.rigs.get(id);
  }

  get operated(): CameraRig {
    return this.rigs.get(this.operatedId) ?? [...this.rigs.values()][0];
  }

  list(): CameraRig[] {
    return [...this.rigs.values()];
  }

  setOperated(id: string) {
    if (!this.rigs.has(id)) return;
    this.operatedId = id;
    this.changed();
  }

  update(dt: number) {
    for (const r of this.rigs.values()) r.update(dt, this.world);
  }

  /** The camera a ray hit, if any (gizmos are operator-only). */
  cameraIdOf(o: THREE.Object3D | null): string | null {
    while (o) {
      if (o.userData.cameraId) return o.userData.cameraId;
      o = o.parent;
    }
    return null;
  }

  gizmos() {
    return this.list().map((r) => r.gizmo);
  }

  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  changed() {
    for (const l of this.listeners) l();
  }
}
