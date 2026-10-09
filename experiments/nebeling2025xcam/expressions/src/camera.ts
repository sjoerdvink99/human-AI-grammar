// tool_1 modify: deterministic camera operations on CameraRecord.
import * as THREE from 'three';
import { CameraRecord, Vec3, cloneCamera } from './state';

const v = (a: Vec3) => new THREE.Vector3(a[0], a[1], a[2]);
const arr = (p: THREE.Vector3): Vec3 => [p.x, p.y, p.z];
const DEG = Math.PI / 180;

/** manual_controls: instruction record */
export interface ManualControls {
  pan: number; // deg, + = left
  tilt: number; // deg, + = up
  roll: number; // deg
  dolly: number; // m along view direction
  truck: number; // m sideways (+ right)
  pedestal: number; // m up
  fov: number; // deg absolute
}

export const ZERO_CONTROLS: ManualControls = { pan: 0, tilt: 0, roll: 0, dolly: 0, truck: 0, pedestal: 0, fov: 50 };

/** Process 1, [tool_1 modify]: apply manual control offsets to an anchored camera. */
export function applyManualControls(base: CameraRecord, c: ManualControls): CameraRecord {
  const pos = v(base.position);
  const tgt = v(base.target);
  const fwd = tgt.clone().sub(pos);
  const dist = Math.max(fwd.length(), 0.5);
  fwd.normalize();
  // yaw / pitch of the base view
  let yaw = Math.atan2(fwd.x, fwd.z);
  let pitch = Math.asin(THREE.MathUtils.clamp(fwd.y, -1, 1));
  yaw += c.pan * DEG;
  pitch = THREE.MathUtils.clamp(pitch + c.tilt * DEG, -89 * DEG, 89 * DEG);
  const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
  const flatFwd = new THREE.Vector3(dir.x, 0, dir.z).normalize();
  const newPos = pos
    .clone()
    .addScaledVector(flatFwd.lengthSq() > 0 ? flatFwd : dir, c.dolly)
    .addScaledVector(right, c.truck)
    .add(new THREE.Vector3(0, c.pedestal, 0));
  newPos.y = Math.max(0.1, newPos.y);
  const newTgt = newPos.clone().addScaledVector(dir, dist);
  return { position: arr(newPos), target: arr(newTgt), fov: clampFov(c.fov), roll: base.roll + c.roll };
}

export function clampFov(f: number) {
  return THREE.MathUtils.clamp(f, 8, 100);
}

/** Process 2, [tool_1 modify]: turn the camera (fixed position) toward a gaze point. */
export function lookAtPoint(cam: CameraRecord, p: Vec3): CameraRecord {
  return { ...cloneCamera(cam), target: [...p] };
}

/**
 * Frame a bounding sphere from a given viewing direction (direction = from camera to subject).
 * Used by viewfinder gestures, voice shots, active speaker and multi-camera aiming.
 */
export function frameSphere(center: Vec3, radius: number, direction: Vec3, fov: number, aspect = 16 / 9, margin = 1.15): CameraRecord {
  const vf = fov * DEG;
  const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
  const half = Math.min(vf, hf) / 2;
  const dist = (radius * margin) / Math.sin(half);
  const d = v(direction).normalize();
  const pos = v(center).addScaledVector(d, -dist);
  pos.y = Math.max(0.15, pos.y);
  return { position: arr(pos), target: [...center], fov, roll: 0 };
}

export type ShotSize = 'close' | 'medium' | 'wide';
export type ShotAngle = 'eye' | 'high' | 'low' | 'top';
export type ShotSide = 'front' | 'back' | 'left' | 'right' | 'current';

export interface Subject {
  center: Vec3; // point of interest (e.g. head for close-ups)
  radius: number;
  heading?: number; // radians, direction subject faces (for front shots)
  height?: number;
}

/** Build a cinematic shot of a subject (close / medium / wide, angle, side). */
export function shotFor(subject: Subject, size: ShotSize, angle: ShotAngle, side: ShotSide, current?: CameraRecord, fov = 40): CameraRecord {
  const h = subject.height ?? 1.7;
  let center: Vec3 = [...subject.center];
  let radius = subject.radius;
  if (subject.height) {
    // persons: subject.center is the feet position
    if (size === 'close') {
      center = [center[0], h - 0.1, center[2]];
      radius = 0.32;
    } else if (size === 'medium') {
      center = [center[0], h * 0.72, center[2]];
      radius = 0.65;
    } else {
      center = [center[0], h * 0.5, center[2]];
      radius = Math.max(1.4, subject.radius);
    }
  } else if (size === 'close') radius = subject.radius * 0.9;
  else if (size === 'wide') radius = subject.radius * 2.2;
  else radius = subject.radius * 1.3;

  // horizontal direction from camera to subject
  let yaw: number;
  const facing = subject.heading ?? 0;
  if (side === 'current' && current) {
    yaw = Math.atan2(center[0] - current.position[0], center[2] - current.position[2]);
  } else {
    // camera sits in front of the subject => looking direction is opposite of facing
    const base = facing + Math.PI;
    const offset = side === 'back' ? Math.PI : side === 'left' ? -Math.PI / 2 : side === 'right' ? Math.PI / 2 : 0;
    yaw = base + offset + (side === 'front' || side === 'current' ? 0.35 : 0); // slight 3/4 angle for front
  }
  const elev = angle === 'high' ? -35 : angle === 'low' ? 20 : angle === 'top' ? -80 : -5;
  const e = elev * DEG;
  const dir: Vec3 = [Math.sin(yaw) * Math.cos(e), Math.sin(e), Math.cos(yaw) * Math.cos(e)];
  return frameSphere(center, radius, dir, fov);
}

/** Smoothly move `a` toward `b` (exponential smoothing; k per second). */
export function smoothCamera(a: CameraRecord, b: CameraRecord, dt: number, k = 4): CameraRecord {
  const t = 1 - Math.exp(-k * dt);
  const l = (x: number, y: number) => x + (y - x) * t;
  return {
    position: [l(a.position[0], b.position[0]), l(a.position[1], b.position[1]), l(a.position[2], b.position[2])],
    target: [l(a.target[0], b.target[0]), l(a.target[1], b.target[1]), l(a.target[2], b.target[2])],
    fov: l(a.fov, b.fov),
    roll: l(a.roll, b.roll),
  };
}

export function cameraDistance(a: CameraRecord, b: CameraRecord) {
  return v(a.position).distanceTo(v(b.position)) + v(a.target).distanceTo(v(b.target)) + Math.abs(a.fov - b.fov) / 10;
}

/** tool_1 translate (part): apply a CameraRecord to a three.js camera. */
export function applyToThree(rec: CameraRecord, cam: THREE.PerspectiveCamera, aspect?: number) {
  cam.position.set(...rec.position);
  cam.up.set(0, 1, 0);
  cam.lookAt(...rec.target);
  cam.rotateZ(rec.roll * DEG);
  cam.fov = rec.fov;
  if (aspect) cam.aspect = aspect;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
}

export function describeCamera(c: CameraRecord) {
  const f = (n: number) => n.toFixed(2);
  return `pos (${c.position.map(f).join(', ')})  target (${c.target.map(f).join(', ')})  fov ${c.fov.toFixed(1)}°  roll ${c.roll.toFixed(1)}°`;
}
