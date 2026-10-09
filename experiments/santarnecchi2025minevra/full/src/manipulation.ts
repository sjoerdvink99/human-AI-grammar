// [human modify] — genai_scene_1 → genai_scene_2 and sketchfab_scene_1 → sketchfab_scene_2.
// Move, rotate, resize, or delete placed objects: gizmo on desktop, controller grab in VR.
import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { Engine, SceneObject } from './scene.ts';

export type GizmoMode = 'translate' | 'rotate' | 'scale';

/** A flat UI surface in VR (the floating panel) that receives controller clicks. */
export interface VRSurface {
  mesh: THREE.Mesh;
  click(uv: THREE.Vector2): void;
  hover(uv: THREE.Vector2 | null): void;
}

export class Manipulator {
  selected: SceneObject | null = null;
  mode: GizmoMode = 'translate';
  private gizmo: TransformControls;
  private raycaster = new THREE.Raycaster();
  private listeners: (() => void)[] = [];
  readonly surfaces: VRSurface[] = [];

  constructor(private engine: Engine) {
    const dom = engine.renderer.domElement;
    this.gizmo = new TransformControls(engine.camera, dom);
    this.gizmo.addEventListener('dragging-changed', (e) => {
      engine.orbit.enabled = !(e as unknown as { value: boolean }).value;
      if (!(e as unknown as { value: boolean }).value) this.afterModify();
    });
    this.gizmo.addEventListener('objectChange', () => this.keepScaleUniform());
    engine.scene.add(this.gizmo.getHelper());

    // Desktop: click to select.
    let down = { x: 0, y: 0 };
    dom.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    dom.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || this.gizmo.dragging) return;
      const r = dom.getBoundingClientRect();
      const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.raycaster.setFromCamera(ndc, engine.camera);
      const hit = this.raycaster.intersectObjects(engine.content.children, true)[0];
      this.select(hit ? engine.ownerOf(hit.object) : null);
    });
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return;
      if (e.key === 'w') this.setMode('translate');
      if (e.key === 'e') this.setMode('rotate');
      if (e.key === 'r') this.setMode('scale');
      if (e.key === 'Delete' || e.key === 'Backspace') this.deleteSelected();
      if (e.key === 'Escape') this.select(null);
    });
    engine.onChange(() => {
      if (this.selected && !engine.objects.includes(this.selected)) this.select(null);
    });
    this.setupVR();
  }

  onChange(f: () => void) { this.listeners.push(f); }
  private emit() { for (const f of this.listeners) f(); }

  select(obj: SceneObject | null) {
    this.selected = obj;
    if (obj) this.gizmo.attach(obj.object);
    else this.gizmo.detach();
    this.emit();
  }

  setMode(mode: GizmoMode) {
    this.mode = mode;
    this.gizmo.setMode(mode);
    this.gizmo.showX = this.gizmo.showZ = mode !== 'rotate';
    this.gizmo.showY = true;
    this.emit();
  }

  deleteSelected() {
    if (!this.selected) return;
    this.engine.remove(this.selected.uid);
    this.select(null);
  }

  private keepScaleUniform() {
    const o = this.selected?.object;
    if (o && this.mode === 'scale') {
      const s = Math.max(0.05, Math.min(20, (o.scale.x + o.scale.y + o.scale.z) / 3));
      o.scale.setScalar(s);
    }
  }

  /** Keep objects on or above the floor after a change; announce the new scene version. */
  private afterModify() {
    const o = this.selected?.object;
    if (o) {
      const b = new THREE.Box3().setFromObject(o);
      if (b.min.y < 0) o.position.y -= b.min.y;
    }
    this.engine.emitChange();
  }

  // ---------- VR controllers ----------
  private setupVR() {
    const { renderer, rig } = this.engine;
    for (let i = 0; i < 2; i++) {
      const controller = renderer.xr.getController(i);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
        new THREE.LineBasicMaterial({ color: 0x7fd3ff }),
      );
      line.scale.z = 5;
      controller.add(line);
      rig.add(controller);
      const grip = renderer.xr.getControllerGrip(i);
      grip.add(new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.12), new THREE.MeshStandardMaterial({ color: 0x333333 })));
      rig.add(grip);

      let source: XRInputSource | null = null;
      let grabbed: SceneObject | null = null;
      let deletePressed = false;
      controller.addEventListener('connected', (e) => (source = (e as unknown as { data: XRInputSource }).data));
      controller.addEventListener('disconnected', () => (source = null));

      const ray = () => {
        const m = new THREE.Matrix4().extractRotation(controller.matrixWorld);
        this.raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
        this.raycaster.ray.direction.set(0, 0, -1).applyMatrix4(m);
      };

      controller.addEventListener('selectstart', () => {
        ray();
        const panelHit = this.raycaster.intersectObjects(this.surfaces.map((s) => s.mesh), false)[0];
        if (panelHit?.uv) {
          this.surfaces.find((s) => s.mesh === panelHit.object)?.click(panelHit.uv);
          return;
        }
        const hit = this.raycaster.intersectObjects(this.engine.content.children, true)[0];
        const owner = hit ? this.engine.ownerOf(hit.object) : null;
        if (owner) {
          grabbed = owner;
          this.select(owner);
          controller.attach(owner.object); // move + rotate with the hand
        }
      });
      controller.addEventListener('selectend', () => {
        if (grabbed) {
          this.engine.content.attach(grabbed.object);
          grabbed = null;
          this.afterModify();
        }
      });

      this.engine.onFrame((dt) => {
        if (!renderer.xr.isPresenting) return;
        ray();
        const panelHit = this.raycaster.intersectObjects(this.surfaces.map((s) => s.mesh), false)[0];
        for (const s of this.surfaces) s.hover(panelHit?.object === s.mesh && panelHit.uv ? panelHit.uv : null);
        line.scale.z = panelHit ? panelHit.distance : 5;
        const pad = source?.gamepad;
        if (!grabbed || !pad) return;
        const [, , ax = 0, ay = 0] = pad.axes;
        // Thumbstick: up/down resizes, left/right rotates around the vertical axis.
        if (Math.abs(ay) > 0.2) grabbed.object.scale.multiplyScalar(1 - ay * dt * 0.8);
        if (Math.abs(ax) > 0.2) grabbed.object.rotateY(-ax * dt * 2);
        // A / X button while holding: delete.
        const pressed = !!pad.buttons[4]?.pressed;
        if (pressed && !deletePressed) {
          const target = grabbed;
          grabbed = null;
          this.engine.remove(target.uid);
          this.select(null);
        }
        deletePressed = pressed;
      });
    }
  }
}
