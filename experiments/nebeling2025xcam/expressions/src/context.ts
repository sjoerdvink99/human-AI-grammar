// Shared application context: scene_1, the camera store, the director's scene view, renderer.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { SceneSim, HELPER_LAYER } from './scene';
import { CameraStore, CameraRecord } from './state';
import { SharedRenderer, makeCameraModel } from './render';
import { applyToThree, describeCamera } from './camera';
import { DEFAULT_RIGS, CameraRig, CutState } from './multicam';

export interface OverviewHandlers {
  down?(e: PointerEvent): void;
  move?(e: PointerEvent): void;
  up?(e: PointerEvent): void;
  /** a click (pointer up without dragging) */
  click?(e: PointerEvent): void;
  leave?(): void;
}

export interface Mode {
  key: string;
  label: string;
  processes: string; // which design processes this mode implements
  hint: string;
  mount(side: HTMLElement): void;
  unmount?(): void;
  update(dt: number): void;
  render(): void;
  overview?: OverviewHandlers;
  /** left mouse button orbits the scene view (false = left button is used by the mode) */
  orbitLeft?: boolean;
  showLiveCamera?: boolean;
  showRigs?: boolean;
}

export function toHelperLayer(o: THREE.Object3D) {
  o.traverse((c) => c.layers.set(HELPER_LAYER));
  return o;
}

export class AppContext {
  sim = new SceneSim();
  camera = new CameraStore();
  renderer = new SharedRenderer();
  /** three.js camera following camera.live (the single virtual camera) */
  liveCam = new THREE.PerspectiveCamera(50, 16 / 9, 0.05, 120);
  /** director's scene view */
  overviewCanvas: HTMLCanvasElement;
  overviewCam = new THREE.PerspectiveCamera(50, 1.5, 0.1, 200);
  controls: OrbitControls;
  helpers = new THREE.Group();
  private liveModel = toHelperLayer(makeCameraModel(0xff3355, 'Camera'));
  private frustumCam = new THREE.PerspectiveCamera(50, 16 / 9, 0.2, 2.5);
  private frustum = new THREE.CameraHelper(this.frustumCam);
  /** cameras_1*: the fixed multi-camera rigs */
  rigs: CameraRig[] = DEFAULT_RIGS.map((r) => ({ ...r, position: [...r.position], target: [...r.target] }));
  /** rigs as currently aimed (cameras_2* in process 7, equal to cameras_1 otherwise) */
  aimedRigs: CameraRig[] = this.rigs.map((r) => ({ ...r }));
  rigCams = this.rigs.map(() => new THREE.PerspectiveCamera(45, 16 / 9, 0.05, 120));
  rigModels = this.rigs.map((r) => toHelperLayer(makeCameraModel(0xffffff, r.name.split(' · ')[0])));
  /** active_camera: selection record shared by processes 7 and 9 (and camera_choice of process 8) */
  cut: CutState = { active: 0, since: 0 };
  mode!: Mode;

  constructor(overviewCanvas: HTMLCanvasElement) {
    this.overviewCanvas = overviewCanvas;
    this.overviewCam.position.set(13, 12, 15);
    this.overviewCam.layers.enable(HELPER_LAYER);
    this.controls = new OrbitControls(this.overviewCam, overviewCanvas);
    this.controls.target.set(0, 0.8, 0);
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.enableDamping = true;
    this.controls.update();
    this.frustum.layers.set(HELPER_LAYER);
    this.helpers.add(this.liveModel, this.frustum, ...this.rigModels);
    this.sim.scene.add(this.helpers);
    // the frustum helper must be updated after its camera changes
  }

  syncLiveCamera() {
    applyToThree(this.camera.live, this.liveCam);
    applyToThree(this.camera.live, this.frustumCam, 16 / 9);
    this.frustum.update();
    this.liveModel.position.copy(this.liveCam.position);
    this.liveModel.quaternion.copy(this.liveCam.quaternion);
    const show = this.mode?.showLiveCamera !== false;
    this.liveModel.visible = show;
    this.frustum.visible = show;
    this.aimedRigs.forEach((r, i) => {
      applyToThree(r, this.rigCams[i]);
      this.rigModels[i].position.copy(this.rigCams[i].position);
      this.rigModels[i].quaternion.copy(this.rigCams[i].quaternion);
      this.rigModels[i].visible = !!this.mode?.showRigs;
      const active = i === this.cut.active;
      (this.rigModels[i].children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.set(active ? 0xff2d2d : 0xdddddd);
    });
  }

  renderOverview() {
    this.controls.update();
    this.renderer.render(this.sim.scene, this.overviewCam, this.overviewCanvas);
  }

  /** Raycast the scene view; returns hit point and the scene object id (if any). */
  pick(e: PointerEvent | MouseEvent, includeFloor = true): { point: THREE.Vector3; objectId: string | null } | null {
    const r = this.overviewCanvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.layers.set(0);
    rc.setFromCamera(ndc, this.overviewCam);
    const targets = this.sim.objects.filter((o) => o.kind !== 'marker').map((o) => o.root);
    const hit = rc.intersectObjects(targets, true)[0];
    if (hit) return { point: hit.point, objectId: hit.object.userData.objectId ?? null };
    if (!includeFloor) return null;
    const floor = this.sim.scene.getObjectByName('floor')!;
    const fh = rc.intersectObject(floor, false)[0];
    return fh ? { point: fh.point, objectId: null } : null;
  }

  describe(c: CameraRecord) {
    return describeCamera(c);
  }
}
