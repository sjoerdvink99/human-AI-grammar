// Process 5, tool_1 translate: force_2 + force_deviation_1 + visual_anchor_1 → arrow_1
// A 3D arrow whose length and colour follow the force deviation and whose direction shows how
// the probe should move (along the probe axis to press harder, against it to relieve force).
import * as THREE from 'three';
import { robotDirToWorld } from '../shared/anchor';
import { clamp, probeAxis } from '../shared/math';
import { VIBRATION } from '../shared/vibration';
import type { Pose, VisualAnchor } from '../shared/types';
import { BAND_COLORS } from './barFeedback';

export const ARROW = { minLen: 0.03, mPerN: 0.009, maxLen: 0.16 };

export function arrowLength(deviation: number): number {
  return clamp(ARROW.minLen + Math.abs(deviation) * ARROW.mPerN, ARROW.minLen, ARROW.maxLen);
}

/** Colour ramps from green (on target) to blue (too little) or red (too much). */
export function arrowColor(deviation: number): THREE.Color {
  const t = clamp((Math.abs(deviation) - VIBRATION.toleranceN) / 8, 0, 1);
  const green = new THREE.Color(BAND_COLORS.near);
  const end = new THREE.Color(deviation < 0 ? BAND_COLORS.below : BAND_COLORS.above);
  return green.lerp(end, t);
}

export class ArrowFeedback {
  readonly group = new THREE.Group();
  private shaft: THREE.Mesh;
  private cone: THREE.Mesh;
  private mat = new THREE.MeshStandardMaterial({ color: BAND_COLORS.near, emissive: 0x111111, depthTest: false, transparent: true });
  private onTarget: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const shaftGeo = new THREE.CylinderGeometry(0.007, 0.007, 1, 16);
    shaftGeo.translate(0, 0.5, 0);
    this.shaft = new THREE.Mesh(shaftGeo, this.mat);
    const coneGeo = new THREE.ConeGeometry(0.018, 0.035, 20);
    coneGeo.translate(0, 0.0175, 0);
    this.cone = new THREE.Mesh(coneGeo, this.mat);
    this.onTarget = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.004, 8, 32), new THREE.MeshBasicMaterial({ color: BAND_COLORS.near, depthTest: false }));
    this.group.add(this.shaft, this.cone, this.onTarget);
    this.group.traverse((o) => (o.renderOrder = 12));
    this.group.visible = false;
    scene.add(this.group);
  }

  /** arrow_1 — positioned at visual_anchor_1, oriented in world space along the needed correction. */
  update(deviation: number, robotPose: Pose, anchor: VisualAnchor) {
    const near = Math.abs(deviation) <= VIBRATION.toleranceN;
    const total = arrowLength(deviation);
    const shaftLen = Math.max(total - 0.035, 0.001);
    this.shaft.scale.y = shaftLen;
    this.cone.position.y = shaftLen;
    this.mat.color.copy(arrowColor(deviation));
    this.shaft.visible = this.cone.visible = !near;
    this.onTarget.visible = near;

    // direction: press along the probe axis when force is too low, pull back when too high
    const a = robotDirToWorld(probeAxis(robotPose.orientation));
    const dir = new THREE.Vector3(a.x, a.y, a.z).multiplyScalar(deviation < 0 ? 1 : -1).normalize();
    // centre the arrow on the anchor
    const start = new THREE.Vector3(anchor.position.x, anchor.position.y, anchor.position.z).addScaledVector(dir, -total / 2);
    this.group.position.copy(start);
    this.group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    if (near) {
      this.group.position.set(anchor.position.x, anchor.position.y, anchor.position.z);
      this.group.quaternion.set(anchor.orientation.x, anchor.orientation.y, anchor.orientation.z, anchor.orientation.w);
      this.onTarget.position.set(0, 0, 0);
    }
  }
}
