// The VR scene view (three.js + WebXR). Renders vr_scene and hosts [human modify]:
// a move/rotate/scale gizmo on desktop and controller grabbing in VR.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { VRButton } from "three/examples/jsm/webxr/VRButton.js";
import type { Asset, Environment, PrimitiveModel, SceneDoc, SceneObject, Vec3 } from "../shared/types.ts";
import type { SceneStore } from "./scene.ts";

const ENV_LOOK: Record<Environment, { sky: number; ground: number; fog: number; light: number }> = {
  forest: { sky: 0x9cc9e8, ground: 0x4f7d3a, fog: 0xb5d3c0, light: 0xfff4dd },
  beach: { sky: 0x8fd3ff, ground: 0xe8d39a, fog: 0xcfeeff, light: 0xffffff },
  desert: { sky: 0xf2c98f, ground: 0xd9a865, fog: 0xf2d6aa, light: 0xffe9c2 },
  city: { sky: 0xb7c3cf, ground: 0x6b6f75, fog: 0xc0c7cf, light: 0xffffff },
  snow: { sky: 0xdbe6f0, ground: 0xf4f7fa, fog: 0xe6edf3, light: 0xf0f6ff },
  space: { sky: 0x05060d, ground: 0x2b2b33, fog: 0x05060d, light: 0xd8e0ff },
  room: { sky: 0xe9e4dc, ground: 0xa07c5a, fog: 0xe9e4dc, light: 0xfff6e8 },
};

const geometries = {
  box: new THREE.BoxGeometry(1, 1, 1),
  sphere: new THREE.SphereGeometry(0.5, 24, 16),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
  cone: new THREE.ConeGeometry(0.5, 1, 24),
  torus: new THREE.TorusGeometry(0.4, 0.1, 12, 32),
};

export function buildPrimitiveModel(model: PrimitiveModel): THREE.Group {
  const g = new THREE.Group();
  g.name = model.name;
  for (const part of model.parts) {
    const mesh = new THREE.Mesh(geometries[part.shape], new THREE.MeshStandardMaterial({ color: part.color, roughness: 0.8 }));
    mesh.position.set(...part.position);
    mesh.rotation.set(...part.rotation);
    mesh.scale.set(...part.scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
}

const gltfLoader = new GLTFLoader();

/** Build the visual for an asset, centred on x/z with its base on y=0. */
export async function buildAsset(asset: Asset): Promise<THREE.Object3D> {
  const inner = asset.kind === "primitives" ? buildPrimitiveModel(asset.model) : (await gltfLoader.loadAsync(asset.url)).scene;
  const box = new THREE.Box3().setFromObject(inner);
  const c = box.getCenter(new THREE.Vector3());
  inner.position.sub(new THREE.Vector3(c.x, box.min.y, c.z));
  const wrapper = new THREE.Group();
  wrapper.add(inner);
  return wrapper;
}

export class Viewer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private objectsRoot = new THREE.Group();
  private envRoot = new THREE.Group();
  private ground: THREE.Mesh;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private nodes = new Map<string, { obj: THREE.Object3D; asset: Asset }>();
  private currentEnv: Environment | null = null;
  private selectedId: string | null = null;
  private syncToken = 0;
  onSelect: (id: string | null) => void = () => {};

  constructor(private container: HTMLElement, private store: SceneStore) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.xr.enabled = true;
    container.appendChild(this.renderer.domElement);
    const vrButton = VRButton.createButton(this.renderer);
    vrButton.classList.add("vr-button");
    container.appendChild(vrButton);

    this.camera = new THREE.PerspectiveCamera(65, 1, 0.05, 300);
    this.camera.position.set(0, 1.6, 4);

    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.2);
    this.sun = new THREE.DirectionalLight(0xffffff, 2);
    this.sun.position.set(6, 10, 4);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15 });
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.MeshStandardMaterial({ roughness: 1 }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.hemi, this.sun, this.ground, this.envRoot, this.objectsRoot);

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, 0.8, 0);
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.02;
    this.orbit.update();

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.addEventListener("dragging-changed", (e) => {
      this.orbit.enabled = !(e as unknown as { value: boolean }).value;
      if (!(e as unknown as { value: boolean }).value) this.commitTransform();
    });
    this.scene.add(this.gizmo.getHelper());

    this.setupPicking();
    this.setupVrControllers();

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    this.renderer.setAnimationLoop(() => this.renderer.render(this.scene, this.camera));

    store.onChange((doc) => this.sync(doc));
    this.sync(store.doc);
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setGizmoMode(mode: "translate" | "rotate" | "scale") {
    this.gizmo.setMode(mode);
  }

  select(id: string | null) {
    this.selectedId = id;
    const node = id ? this.nodes.get(id) : undefined;
    if (node) this.gizmo.attach(node.obj);
    else this.gizmo.detach();
    this.onSelect(node ? id : null);
  }

  /** Where tool_3 compose should place a new asset: on the ground in front of the viewer, at a sensible size. */
  async placementFor(asset: Asset, targetSize?: number): Promise<{ position: Vec3; scale: number }> {
    const obj = await buildAsset(asset);
    const size = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    let scale = 1;
    if (targetSize) scale = targetSize / maxDim;
    else if (maxDim < 0.2 || maxDim > 8) scale = 1.5 / maxDim;

    const cam = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    const pos = new THREE.Vector3();
    const dir = new THREE.Vector3();
    cam.getWorldPosition(pos);
    cam.getWorldDirection(dir);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
    dir.normalize();
    const dist = 2.2 + maxDim * scale * 0.5;
    // nudge sideways if something is already there
    const base = pos.clone().addScaledVector(dir, dist);
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const r = maxDim * scale * 0.5;
    let target = base;
    for (const off of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.0, -2.0, 2.4, -2.4]) {
      const c = base.clone().addScaledVector(side, off);
      if (!this.occupied(c, r)) { target = c; break; }
    }
    return { position: [target.x, 0, target.z], scale };
  }

  private occupied(p: THREE.Vector3, r: number) {
    for (const { obj } of this.nodes.values()) {
      const box = new THREE.Box3().setFromObject(obj);
      const size = box.getSize(new THREE.Vector3());
      const c = box.getCenter(new THREE.Vector3());
      if (Math.hypot(c.x - p.x, c.z - p.z) < r + Math.max(size.x, size.z) / 2 + 0.2) return true;
    }
    return false;
  }

  private async sync(doc: SceneDoc) {
    const token = ++this.syncToken;
    this.applyEnvironment(doc.environment);
    const live = new Set(doc.objects.map((o) => o.id));
    for (const [id, node] of this.nodes) {
      if (!live.has(id)) {
        if (this.selectedId === id) this.select(null);
        this.objectsRoot.remove(node.obj);
        this.nodes.delete(id);
      }
    }
    for (const o of doc.objects) {
      let node = this.nodes.get(o.id);
      if (!node || node.asset !== o.asset) {
        let obj: THREE.Object3D;
        try {
          obj = await buildAsset(o.asset);
        } catch (e) {
          console.error("could not load asset", e);
          continue;
        }
        if (token !== this.syncToken) return; // a newer document is being applied
        // another sync may have finished building this object while we awaited
        const cur = this.nodes.get(o.id);
        if (cur && cur.asset === o.asset) node = cur;
        else {
          if (cur) this.objectsRoot.remove(cur.obj);
          obj.userData.sceneId = o.id;
          obj.traverse((c) => { c.castShadow = true; c.receiveShadow = true; });
          this.objectsRoot.add(obj);
          node = { obj, asset: o.asset };
          this.nodes.set(o.id, node);
        }
      }
      applyTransform(node.obj, o);
    }
    if (this.selectedId && !this.nodes.has(this.selectedId)) this.select(null);
  }

  private applyEnvironment(env: Environment) {
    if (env === this.currentEnv) return;
    this.currentEnv = env;
    const look = ENV_LOOK[env];
    this.scene.background = new THREE.Color(look.sky);
    this.scene.fog = new THREE.Fog(look.fog, 20, 60);
    (this.ground.material as THREE.MeshStandardMaterial).color.setHex(look.ground);
    this.sun.color.setHex(look.light);
    this.hemi.color.setHex(look.sky);
    this.hemi.groundColor.setHex(look.ground);
    this.envRoot.clear();
    if (env === "space") {
      const n = 1500;
      const pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const v = new THREE.Vector3().randomDirection().multiplyScalar(80);
        v.y = Math.abs(v.y);
        pos.set([v.x, v.y, v.z], i * 3);
      }
      const geo = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this.envRoot.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.25, fog: false })));
    }
    if (env === "room") {
      const mat = new THREE.MeshStandardMaterial({ color: 0xf3efe8, side: THREE.BackSide });
      const room = new THREE.Mesh(new THREE.BoxGeometry(14, 4, 14), mat);
      room.position.y = 2;
      room.receiveShadow = true;
      this.envRoot.add(room);
    }
  }

  private commitTransform(obj?: THREE.Object3D) {
    const target = obj ?? this.gizmo.object;
    const id = target?.userData.sceneId as string | undefined;
    if (!target || !id) return;
    this.store.updateTransform(id, {
      position: target.position.toArray() as Vec3,
      rotation: [target.rotation.x, target.rotation.y, target.rotation.z],
      scale: target.scale.toArray() as Vec3,
    });
  }

  private rootOf(o: THREE.Object3D | null): THREE.Object3D | null {
    while (o && o.parent && o.parent !== this.objectsRoot) o = o.parent;
    return o && o.parent === this.objectsRoot ? o : null;
  }

  private setupPicking() {
    const ray = new THREE.Raycaster();
    let down = { x: 0, y: 0 };
    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => (down = { x: e.clientX, y: e.clientY }));
    el.addEventListener("pointerup", (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || this.gizmo.dragging) return;
      const r = el.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
      const hit = ray.intersectObjects(this.objectsRoot.children, true)[0];
      const root = this.rootOf(hit?.object ?? null);
      this.select((root?.userData.sceneId as string) ?? null);
    });
  }

  private setupVrControllers() {
    const ray = new THREE.Raycaster();
    const rotation = new THREE.Matrix4();
    for (let i = 0; i < 2; i++) {
      const controller = this.renderer.xr.getController(i);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -5)]),
        new THREE.LineBasicMaterial({ color: 0xffffff }),
      );
      controller.add(line);
      this.scene.add(controller);
      controller.addEventListener("selectstart", () => {
        rotation.identity().extractRotation(controller.matrixWorld);
        ray.ray.origin.setFromMatrixPosition(controller.matrixWorld);
        ray.ray.direction.set(0, 0, -1).applyMatrix4(rotation);
        const root = this.rootOf(ray.intersectObjects(this.objectsRoot.children, true)[0]?.object ?? null);
        if (!root) return;
        controller.attach(root);
        controller.userData.held = root;
      });
      controller.addEventListener("selectend", () => {
        const held = controller.userData.held as THREE.Object3D | undefined;
        if (!held) return;
        this.objectsRoot.attach(held);
        controller.userData.held = undefined;
        this.commitTransform(held);
      });
    }
  }
}

function applyTransform(obj: THREE.Object3D, o: SceneObject) {
  obj.position.set(...o.position);
  obj.rotation.set(...o.rotation);
  obj.scale.set(...o.scale);
}
