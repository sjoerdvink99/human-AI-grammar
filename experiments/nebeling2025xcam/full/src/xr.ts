import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { XRHandModelFactory } from 'three/addons/webxr/XRHandModelFactory.js';
import type { App } from './app';
import type { ManualControl } from './processes/p1_manual';
import type { Viewfinder } from './processes/p3_viewfinder';
import type { VoiceTargeting } from './processes/p4_voice';
import type { TrackMotion } from './processes/p5_track';
import type { ManualSwitching } from './processes/p8_manualSwitch';
import { OPERATOR_LAYER } from './scene/world';

interface Ctl {
  ray: THREE.Group;
  grip: THREE.Group;
  source: XRInputSource | null;
  prev: boolean[];
}

/**
 * WebXR operation of tool_1:
 *  - right grip: grab the operated camera (process 1), right thumbstick: zoom / fov
 *  - left thumbstick: move the operator
 *  - right trigger: add a track point in Track mode (process 5) / take the pointed camera (process 8)
 *  - both triggers together: frame with the controllers (process 3); hands: thumb+index frame
 *  - left X button: push-to-talk (process 4)
 *  - head gaze: autofocus (process 2) and dwell switching (process 8)
 *  - a handheld monitor on the left controller shows Preview and Program
 */
export class XRSupport {
  readonly player = new THREE.Group();
  private ctl: Ctl[] = [];
  private grab: { offset: THREE.Matrix4 } | null = null;
  private monitorTex: THREE.CanvasTexture;
  private monitorCanvas = document.createElement('canvas');
  private bothTriggersArmed = true;

  constructor(
    private app: App,
    private manual: ManualControl,
    private viewfinder: Viewfinder,
    private voice: VoiceTargeting,
    private track: TrackMotion,
    private switching: ManualSwitching,
  ) {
    const r = app.renderer;
    r.xr.enabled = true;
    const btn = VRButton.createButton(r);
    btn.classList.add('vr-button');
    app.viewport.appendChild(btn);
    app.world.scene.add(this.player);

    this.monitorCanvas.width = 640;
    this.monitorCanvas.height = 800;
    this.monitorTex = new THREE.CanvasTexture(this.monitorCanvas);
    this.monitorTex.colorSpace = THREE.SRGBColorSpace;

    const handFactory = new XRHandModelFactory();
    for (let i = 0; i < 2; i++) {
      const ray = r.xr.getController(i);
      const grip = r.xr.getControllerGrip(i);
      const c: Ctl = { ray, grip, source: null, prev: [] };
      ray.addEventListener('connected', (e) => (c.source = (e as unknown as { data: XRInputSource }).data));
      ray.addEventListener('disconnected', () => (c.source = null));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -4)]), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5 }));
      line.layers.set(OPERATOR_LAYER);
      ray.add(line);
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.12), new THREE.MeshStandardMaterial({ color: '#444' }));
      body.layers.set(OPERATOR_LAYER);
      grip.add(body);
      const hand = r.xr.getHand(i);
      const model = handFactory.createHandModel(hand, 'boxes');
      model.traverse((o) => o.layers.set(OPERATOR_LAYER));
      hand.add(model);
      this.player.add(ray, grip, hand);
      this.ctl.push(c);
    }
    // handheld monitor on controller 0 (usually the left hand)
    const monitor = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.25), new THREE.MeshBasicMaterial({ map: this.monitorTex, side: THREE.DoubleSide }));
    monitor.position.set(0, 0.08, -0.06);
    monitor.rotation.x = -0.6;
    monitor.layers.set(OPERATOR_LAYER);
    this.ctl[0].grip.add(monitor);

    r.xr.addEventListener('sessionstart', () => {
      this.player.position.set(0, 0, 5);
      app.log(1, 'VR session started');
    });
    r.xr.addEventListener('sessionend', () => this.player.position.set(0, 0, 0));
  }

  private side(handedness: 'left' | 'right'): Ctl | undefined {
    return this.ctl.find((c) => c.source?.handedness === handedness) ?? this.ctl[handedness === 'left' ? 0 : 1];
  }

  private pressed(c: Ctl | undefined, button: number) {
    return !!c?.source?.gamepad?.buttons[button]?.pressed;
  }

  /** rising edge of a button since the last frame */
  private edge(c: Ctl | undefined, button: number) {
    if (!c) return false;
    const now = this.pressed(c, button);
    const was = c.prev[button] ?? false;
    return now && !was;
  }

  update(dt: number) {
    if (!this.app.renderer.xr.isPresenting) return;
    const L = this.side('left'), R = this.side('right');
    this.drawMonitor();

    // locomotion (left stick)
    const la = L?.source?.gamepad?.axes ?? [];
    const lx = la[2] ?? 0, ly = la[3] ?? 0;
    if (Math.abs(lx) > 0.15 || Math.abs(ly) > 0.15) {
      const head = this.app.renderer.xr.getCamera();
      const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(head.quaternion).setY(0).normalize();
      const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
      this.player.position.addScaledVector(fwd, -ly * dt * 2.5).addScaledVector(right, lx * dt * 2.5);
    }

    // process 1: grab the operated camera with the right grip
    if (R) {
      const rig = this.app.cameras.operated;
      if (this.pressed(R, 1)) {
        R.grip.updateMatrixWorld();
        if (!this.grab) {
          this.grab = { offset: R.grip.matrixWorld.clone().invert().multiply(rig.three.matrixWorld) };
          this.app.log(1, 'human specify → manual_controls', 'VR grab');
        }
        const m = R.grip.matrixWorld.clone().multiply(this.grab.offset);
        const p = new THREE.Vector3(), q = new THREE.Quaternion();
        m.decompose(p, q, new THREE.Vector3());
        const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
        this.manual.specify({ source: 'vr-controller', pose: { position: p, yaw: e.y, pitch: e.x, roll: e.z } });
      } else this.grab = null;
      const ra = R.source?.gamepad?.axes ?? [];
      const ry = ra[3] ?? 0, rx = ra[2] ?? 0;
      if (Math.abs(ry) > 0.2) this.manual.specify({ source: 'vr-controller', zoomFactor: Math.exp(-ry * dt * 1.2) });
      if (Math.abs(rx) > 0.4) this.manual.specify({ source: 'vr-controller', fovDelta: rx * dt * 20 });
    }

    // process 3 with controllers: both triggers pressed together
    const both = this.pressed(L, 0) && this.pressed(R, 0);
    if (both && this.bothTriggersArmed && L && R) {
      this.bothTriggersArmed = false;
      const a = L.ray.getWorldPosition(new THREE.Vector3()), b = R.ray.getWorldPosition(new THREE.Vector3());
      this.viewfinder.frameFromPoints([a, b], 'controllers');
    } else if (!this.pressed(L, 0) && !this.pressed(R, 0)) this.bothTriggersArmed = true;

    // right trigger alone: track point (process 5) or take pointed camera (process 8)
    if (R && this.edge(R, 0) && !this.pressed(L, 0)) {
      if (this.app.mode === 'track') this.track.addPoint(R.ray.getWorldPosition(new THREE.Vector3()));
      else {
        const ray = new THREE.Raycaster();
        ray.layers.set(OPERATOR_LAYER);
        R.ray.updateMatrixWorld();
        ray.set(R.ray.getWorldPosition(new THREE.Vector3()), new THREE.Vector3(0, 0, -1).transformDirection(R.ray.matrixWorld));
        const hit = ray.intersectObjects(this.app.cameras.gizmos(), true)[0];
        const id = hit && this.app.cameras.cameraIdOf(hit.object);
        if (id) this.switching.select(id, 'click');
      }
    }

    // process 4: push-to-talk on left X (button 4)
    if (L) {
      if (this.edge(L, 4)) this.voice.pushToTalk(true);
      else if (!this.pressed(L, 4) && L.prev[4]) this.voice.pushToTalk(false);
    }

    this.viewfinder.updateHands();

    for (const c of this.ctl) c.prev = (c.source?.gamepad?.buttons ?? []).map((b) => b.pressed);
  }

  private drawMonitor() {
    const g = this.monitorCanvas.getContext('2d')!;
    g.fillStyle = '#111';
    g.fillRect(0, 0, 640, 800);
    g.fillStyle = '#3fa9ff';
    g.font = '600 24px system-ui';
    g.fillText(`PREVIEW · ${this.app.cameras.operated.record.name}`, 12, 30);
    g.drawImage(this.app.views.preview, 0, 40, 640, 360);
    g.fillStyle = '#ff2a2a';
    g.fillText(`PROGRAM · ${this.app.cameras.get(this.app.views.programId)?.record.name}`, 12, 430);
    g.drawImage(this.app.views.program, 0, 440, 640, 360);
    this.monitorTex.needsUpdate = true;
  }
}
