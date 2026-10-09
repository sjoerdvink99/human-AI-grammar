// tool_3 — the VR application engine: renderer, WebXR, vr_scene registry, and compose (placement).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { buildEnvironment } from './environments.ts';
import { buildPrimitiveModel } from './primitives.ts';
import type { EnvironmentId, PrimitiveModel, RetrievedModel, SceneSummary } from '../shared/types.ts';

export type Origin = 'genai' | 'library';

/** One placed object in vr_scene. genai_scene / sketchfab_scene = vr_scene with such an object added. */
export interface SceneObject {
  uid: string;
  name: string;
  origin: Origin;
  /** Prompt that produced it, for provenance. */
  prompt: string;
  object: THREE.Object3D;
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  /** VR rig: the user's play space (camera + controllers). */
  readonly rig = new THREE.Group();
  readonly orbit: OrbitControls;
  readonly content = new THREE.Group();
  /** vr_scene: the placed objects, in placement order. */
  readonly objects: SceneObject[] = [];
  environment: EnvironmentId = 'living_room';
  private envGroup: THREE.Group | null = null;
  private frameHooks: ((dt: number) => void)[] = [];
  private listeners: (() => void)[] = [];

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.xr.enabled = true;
    container.appendChild(this.renderer.domElement);
    container.appendChild(VRButton.createButton(this.renderer));

    this.camera = new THREE.PerspectiveCamera(70, container.clientWidth / container.clientHeight, 0.05, 300);
    this.camera.position.set(0, 1.6, 3);
    this.rig.add(this.camera);
    this.scene.add(this.rig, this.content);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, 1, 0);
    this.orbit.maxPolarAngle = Math.PI * 0.495;
    this.orbit.update();

    // Entering VR: the headset owns the camera pose; reset the rig to the origin.
    this.renderer.xr.addEventListener('sessionstart', () => {
      this.rig.position.set(0, 0, 3);
    });
    this.renderer.xr.addEventListener('sessionend', () => {
      this.rig.position.set(0, 0, 0);
      this.camera.position.set(0, 1.6, 3);
      this.orbit.update();
    });

    new ResizeObserver(() => {
      const w = container.clientWidth, h = container.clientHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    }).observe(container);

    const clock = new THREE.Clock();
    this.renderer.setAnimationLoop(() => {
      const dt = clock.getDelta();
      for (const f of this.frameHooks) f(dt);
      this.renderer.render(this.scene, this.camera);
    });
    this.setEnvironment(this.environment);
  }

  onFrame(f: (dt: number) => void) { this.frameHooks.push(f); }
  onChange(f: () => void) { this.listeners.push(f); }
  emitChange() { for (const f of this.listeners) f(); }

  setEnvironment(id: EnvironmentId) {
    if (this.envGroup) this.scene.remove(this.envGroup);
    this.environment = id;
    this.envGroup = buildEnvironment(id, this.scene);
    this.scene.add(this.envGroup);
    this.emitChange();
  }

  /** Summary of vr_scene sent with compose requests (tool_1 input). */
  summary(): SceneSummary {
    return { objects: this.objects.map((o) => ({ name: o.name, origin: o.origin })) };
  }

  /** Where the user is looking, projected on the floor ~2.5 m ahead. */
  private spawnPoint(): THREE.Vector3 {
    const cam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    const pos = cam.getWorldPosition(new THREE.Vector3());
    const dir = cam.getWorldDirection(new THREE.Vector3());
    dir.y = 0;
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    dir.normalize();
    return pos.add(dir.multiplyScalar(2.5)).setY(0);
  }

  /** tool_3 compose: generated_model / retrieved_model + vr_scene → genai_scene / sketchfab_scene. */
  composeIntoScene(object: THREE.Object3D, meta: { name: string; origin: Origin; prompt: string }): SceneObject {
    object.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });
    // Rest on the floor, footprint centered on the origin of `object`.
    object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    const holder = new THREE.Group();
    holder.add(object);
    object.position.sub(new THREE.Vector3(center.x, box.min.y, center.z));

    // Face the user, then slide sideways until the footprint is free.
    const spawn = this.spawnPoint();
    const cam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    const camPos = cam.getWorldPosition(new THREE.Vector3());
    holder.rotation.y = Math.atan2(camPos.x - spawn.x, camPos.z - spawn.z);
    const side = new THREE.Vector3(Math.cos(holder.rotation.y), 0, -Math.sin(holder.rotation.y));
    const radius = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
    const free = (p: THREE.Vector3) =>
      this.objects.every((o) => {
        const b = new THREE.Box3().setFromObject(o.object);
        const r = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2;
        const c = b.getCenter(new THREE.Vector3()).setY(0);
        return c.distanceTo(p) > r + radius + 0.1;
      });
    const candidate = spawn.clone();
    for (let i = 1; i < 12 && !free(candidate); i++) {
      const step = Math.ceil(i / 2) * (radius + 0.3) * (i % 2 ? 1 : -1);
      candidate.copy(spawn).addScaledVector(side, step);
    }
    holder.position.copy(candidate);

    const entry: SceneObject = {
      uid: `obj_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: meta.name,
      origin: meta.origin,
      prompt: meta.prompt,
      object: holder,
    };
    holder.userData.sceneObjectUid = entry.uid;
    holder.name = meta.name;
    this.content.add(holder);
    this.objects.push(entry);
    this.emitChange();
    return entry;
  }

  remove(uid: string) {
    const i = this.objects.findIndex((o) => o.uid === uid);
    if (i < 0) return;
    const [o] = this.objects.splice(i, 1);
    o.object.removeFromParent();
    this.emitChange();
  }

  /** Finds the SceneObject that owns a hit mesh. */
  ownerOf(obj: THREE.Object3D | null): SceneObject | null {
    for (let o = obj; o; o = o.parent) {
      const uid = o.userData.sceneObjectUid;
      if (uid) return this.objects.find((s) => s.uid === uid) ?? null;
    }
    return null;
  }
}

export function objectFromGenerated(model: PrimitiveModel): THREE.Object3D {
  return buildPrimitiveModel(model);
}

const gltfLoader = new GLTFLoader();
export async function objectFromRetrieved(model: RetrievedModel): Promise<THREE.Object3D> {
  const gltf = await gltfLoader.loadAsync(model.gltfUrl);
  const root = gltf.scene;
  // Poly Haven assets are authored in metres; fall back to the catalogue's dimensions if not.
  const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
  if (model.dimensionsMeters) {
    const expected = Math.max(...model.dimensionsMeters);
    const actual = Math.max(size.x, size.y, size.z);
    if (actual > 0 && (actual / expected > 3 || expected / actual > 3)) root.scale.multiplyScalar(expected / actual);
  }
  return root;
}
