import * as THREE from 'three';
import type { App } from '../app';
import { OPERATOR_LAYER } from '../scene/world';
import { gazeRaycaster } from './gaze';

/** gaze_target — the scene object the operator is looking at. */
export interface GazeTarget {
  objectId: string;
  name: string;
  point: THREE.Vector3;
}

/**
 * Process 2 — Gaze-based autofocus.
 *   [human select] → gaze_target (head ray in VR, pointer on desktop)
 *   [tool_1 modify] → camera_3 (focusDistance follows the gaze target)
 *   [tool_1 translate] → view_2
 */
export class GazeAutofocus {
  enabled = false;
  target: GazeTarget | null = null;
  /** seconds for a focus pull */
  pullTime = 0.35;
  private reticle: THREE.Mesh;

  constructor(private app: App) {
    this.reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.08, 0.12, 32),
      new THREE.MeshBasicMaterial({ color: '#00ff88', side: THREE.DoubleSide, depthTest: false, transparent: true }),
    );
    this.reticle.layers.set(OPERATOR_LAYER);
    this.reticle.renderOrder = 20;
    this.reticle.visible = false;
    app.world.scene.add(this.reticle);
  }

  setEnabled(v: boolean) {
    this.enabled = v;
    const rig = this.app.cameras.operated;
    if (v && rig.record.aperture < 2) rig.record.aperture = 4; // make focus visible
    this.app.log(2, 'enabled', String(v));
    if (!v) {
      this.target = null;
      this.reticle.visible = false;
    }
  }

  /** [human select]: the object hit by the gaze ray. */
  private select(): GazeTarget | null {
    const ray = gazeRaycaster(this.app);
    if (!ray) return null;
    const hit = ray.intersectObjects(this.app.world.pickables(), true)[0];
    if (!hit) return null;
    const id = this.app.world.objectIdOf(hit.object);
    if (!id) return null;
    return { objectId: id, name: this.app.world.objects.get(id)!.info.name, point: hit.point.clone() };
  }

  update(dt: number) {
    if (!this.enabled) return;
    const t = this.select();
    if (t && t.objectId !== this.target?.objectId) this.app.log(2, 'human select → gaze_target', t.name);
    if (t) this.target = t;
    if (!this.target) return;
    // keep the reticle on the gazed object
    this.reticle.visible = true;
    this.reticle.position.copy(this.target.point);
    this.reticle.lookAt(this.app.renderer.xr.isPresenting ? this.app.renderer.xr.getCamera().position : this.app.operator.position);
    // [tool_1 modify] → camera_3: pull focus to the gaze target
    const rig = this.app.cameras.operated;
    const d = rig.three.position.distanceTo(this.target.point);
    const k = 1 - Math.exp(-dt / Math.max(0.01, this.pullTime / 3));
    rig.record.focusDistance += (d - rig.record.focusDistance) * k;
  }
}
