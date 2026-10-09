import * as THREE from 'three';
import type { App } from '../app';
import type { CalibrationPair } from '../types';
import { makeCamera, VIEW_ASPECT } from '../camera/cameras';
import { OPERATOR_LAYER } from '../scene/world';
import { solveCameraPose } from './calibrationSolver';

export const MR_CAMERA_ID = 'cam_mr';

/**
 * Process 12 — Mixed reality camera alignment.
 *   scene_1 + webcam_view_1 → [human specify] → calibration_1 (three matched points)
 *   → [tool_1 modify] → aligned_camera_1 → [tool_1 translate] → mixed_reality_view_1
 */
export class MixedReality {
  /** webcam_view (live webcam, or a still photo as a fallback) */
  source: HTMLVideoElement | HTMLImageElement | null = null;
  /** calibration */
  pairs: CalibrationPair[] = [0, 1, 2].map(() => ({ image: null, world: null }));
  activePair = 0;
  /** vertical field of view of the webcam (of the 16:9 crop), degrees */
  webcamFov = 45;
  lastRms: number | null = null;
  private markers = new THREE.Group();
  onUpdate: () => void = () => {};

  constructor(private app: App) {
    this.markers.layers.set(OPERATOR_LAYER);
    app.world.scene.add(this.markers);
    const el = app.renderer.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => {
      if (app.mode !== 'calibrate' || !down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5 || !app.pointer) return;
      const ray = new THREE.Raycaster();
      ray.setFromCamera(app.pointer, app.operator);
      const hit = ray.intersectObjects([app.world.environment, ...app.world.pickables()], true)[0];
      if (hit) this.setWorldPoint(hit.point);
    });
  }

  async startWebcam() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 } });
    const v = document.createElement('video');
    v.srcObject = stream;
    v.muted = true;
    v.playsInline = true;
    await v.play();
    this.setSource(v);
    this.app.log(12, 'webcam_view', `${v.videoWidth}×${v.videoHeight}`);
  }

  useImage(file: File) {
    const img = new Image();
    img.onload = () => {
      this.setSource(img);
      this.app.log(12, 'webcam_view', `still image ${img.naturalWidth}×${img.naturalHeight}`);
    };
    img.src = URL.createObjectURL(file);
  }

  private setSource(el: HTMLVideoElement | HTMLImageElement) {
    if (this.source instanceof HTMLVideoElement) (this.source.srcObject as MediaStream | null)?.getTracks().forEach((t) => t.stop());
    this.source = el;
    this.app.views.webcam = el;
    this.onUpdate();
  }

  /** [human specify] → calibration: image point (normalized coords on the 16:9 crop) */
  setImagePoint(u: number, v: number) {
    this.pairs[this.activePair].image = { u, v };
    this.app.log(12, 'human specify → calibration', `pair ${this.activePair + 1} image (${u.toFixed(2)}, ${v.toFixed(2)})`);
    this.advance();
  }

  /** [human specify] → calibration: matching scene point */
  setWorldPoint(p: THREE.Vector3) {
    this.pairs[this.activePair].world = { x: p.x, y: p.y, z: p.z };
    this.app.log(12, 'human specify → calibration', `pair ${this.activePair + 1} scene (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
    this.drawMarkers();
    this.advance();
  }

  private advance() {
    const pr = this.pairs[this.activePair];
    if (pr.image && pr.world) {
      const next = this.pairs.findIndex((p) => !p.image || !p.world);
      if (next >= 0) this.activePair = next;
    }
    this.onUpdate();
  }

  reset() {
    this.pairs = [0, 1, 2].map(() => ({ image: null, world: null }));
    this.activePair = 0;
    this.lastRms = null;
    this.drawMarkers();
    this.onUpdate();
  }

  get complete() {
    return this.pairs.every((p) => p.image && p.world);
  }

  private drawMarkers() {
    this.markers.clear();
    const colors = ['#ff4757', '#2ed573', '#1e90ff'];
    this.pairs.forEach((p, i) => {
      if (!p.world) return;
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.1), new THREE.MeshBasicMaterial({ color: colors[i], depthTest: false }));
      m.position.set(p.world.x, p.world.y, p.world.z);
      m.layers.set(OPERATOR_LAYER);
      m.renderOrder = 40;
      this.markers.add(m);
    });
  }

  /** [tool_1 modify] → aligned_camera, then [tool_1 translate] → mixed_reality_view (shown in Preview). */
  align() {
    if (!this.complete) return;
    const pairs = this.pairs.map((p) => ({ image: p.image!, world: p.world! }));
    const { pose, rms } = solveCameraPose(pairs, this.webcamFov, VIEW_ASPECT);
    this.lastRms = rms;
    let rig = this.app.cameras.get(MR_CAMERA_ID);
    if (!rig) rig = this.app.cameras.add(makeCamera({ id: MR_CAMERA_ID, name: 'Cam MR · Webcam', color: '#00b894', kind: 'mixed-reality', aperture: 0, stabilization: 0, smoothing: 0, locks: { x: false, y: false, z: false, yaw: false, pitch: false, roll: false } }));
    rig.record.fov = this.webcamFov;
    rig.record.zoom = 1;
    rig.setTarget(null, null);
    rig.snap({ position: new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z), yaw: pose.yaw, pitch: pose.pitch, roll: pose.roll });
    this.app.cameras.setOperated(MR_CAMERA_ID);
    this.app.log(12, 'tool_1 modify → aligned_camera', `RMS error ${(rms * 100).toFixed(2)}% of frame`);
    this.app.log(12, 'tool_1 translate → mixed_reality_view', 'shown in Preview');
    this.onUpdate();
  }
}
