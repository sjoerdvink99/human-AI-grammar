// Simulated mobile AR view. The scanned point cloud stands in for the live camera image of the real
// location; virtual objects are rendered through the registration estimated by tool_7.
// This module is the client half of tool_9 (rendering ar_scene from scene_graph).
import * as THREE from 'three';
import type { Asset, Pose, SceneGraph, Vec3 } from '../shared/types';
import { splatGray, LOC_W, LOC_H } from '../shared/camera';
import { buildAsset } from './meshes';

export interface Ghost { key: string; asset: Asset; position: Vec3; rotationY: number; scale: number; color: string; label: string }
export type TapHit = { objectId: string } | { point: Vec3 } | null;

const poseMatrix = (p: Pose) => new THREE.Matrix4().compose(
  new THREE.Vector3(...p.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));

export class ARView {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  /** true device pose in the world (unknown to the app until tool_7 localizes it) */
  device: Pose = { position: [6.5, 1.5, 8.5], yaw: 0.6, pitch: -0.12 };
  /** maps the app/scene-graph frame onto the world; null until localized */
  registration: THREE.Matrix4 | null = null;
  appRoot = new THREE.Group(); // everything in scene-graph coordinates
  virtualGroup = new THREE.Group();
  graphGroup = new THREE.Group();
  ghostGroup = new THREE.Group();
  highlightGroup = new THREE.Group();
  reticle: THREE.Mesh;
  cloud: { xyz: Float32Array; rgb: Uint8Array } | null = null;
  points: THREE.Points | null = null;
  objects = new Map<string, THREE.Group>();
  placing = false;
  showGraph = false;
  onTap: (hit: TapHit) => void = () => {};
  private keys = new Set<string>();
  private held = new Set<string>();
  private raycaster = new THREE.Raycaster();

  constructor(private el: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    el.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(60, 1, 0.05, 200);
    this.scene.background = new THREE.Color('#a9cbe8');
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x667755, 1.4));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5); sun.position.set(4, 8, 3); this.scene.add(sun);
    this.appRoot.matrixAutoUpdate = false;
    this.appRoot.visible = false;
    this.appRoot.add(this.virtualGroup, this.graphGroup, this.ghostGroup, this.highlightGroup);
    this.scene.add(this.appRoot);
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.26, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf2b632, side: THREE.DoubleSide }));
    this.reticle.visible = false;
    this.appRoot.add(this.reticle);
    this.bindInput();
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.renderer.setAnimationLoop((t) => this.tick(t));
  }

  async loadWorld(url: string, count: number) {
    const buf = await (await fetch(url)).arrayBuffer();
    const xyz = new Float32Array(buf, 0, count * 3), rgb = new Uint8Array(buf, count * 12, count * 3);
    this.cloud = { xyz, rgb };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(xyz, 3));
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(rgb, (v) => v / 255), 3));
    if (this.points) this.scene.remove(this.points);
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.13, vertexColors: true, sizeAttenuation: true }));
    this.scene.add(this.points);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(28, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#8f8d88' }));
    ground.position.y = -0.03;
    this.scene.add(ground);
  }

  resize() {
    const w = this.el.clientWidth, h = this.el.clientHeight;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- device movement
  private bindInput() {
    const c = this.renderer.domElement;
    let drag: { x: number; y: number; moved: boolean } | null = null;
    c.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; c.setPointerCapture(e.pointerId); });
    c.addEventListener('pointermove', (e) => {
      if (this.placing) this.updateReticle(e);
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      if (drag.moved) {
        this.device.yaw -= dx * 0.005;
        this.device.pitch = Math.max(-1.2, Math.min(1.0, this.device.pitch - dy * 0.004));
        drag.x = e.clientX; drag.y = e.clientY;
      }
    });
    c.addEventListener('pointerup', (e) => { if (drag && !drag.moved) this.onTap(this.pick(e)); drag = null; });
    addEventListener('keydown', (e) => { if (!(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) this.keys.add(e.key.toLowerCase()); });
    addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
  }
  hold(dir: string, on: boolean) { if (on) this.held.add(dir); else this.held.delete(dir); }

  private tick(_t: number) {
    const k = this.keys, h = this.held;
    const f = (k.has('w') || k.has('arrowup') || h.has('fwd') ? 1 : 0) - (k.has('s') || k.has('arrowdown') || h.has('back') ? 1 : 0);
    const r = (k.has('d') || k.has('arrowright') || h.has('right') ? 1 : 0) - (k.has('a') || k.has('arrowleft') || h.has('left') ? 1 : 0);
    if (f || r) {
      const sp = 0.06, y = this.device.yaw;
      const p = this.device.position;
      p[0] = Math.max(-12, Math.min(12, p[0] + (-Math.sin(y) * f + Math.cos(y) * r) * sp));
      p[2] = Math.max(-11, Math.min(12, p[2] + (-Math.cos(y) * f - Math.sin(y) * r) * sp));
    }
    this.camera.position.set(...this.device.position);
    this.camera.rotation.set(this.device.pitch, this.device.yaw, 0, 'YXZ');
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------- tool_7 support
  /** camera_frames: three low-res captures while the phone pans; relative yaw from the IMU. */
  async captureFrames(): Promise<{ pixels: (number | null)[]; dyaw: number; pitch: number }[]> {
    if (!this.cloud) throw new Error('scan not loaded');
    const out = [];
    const start = this.device.yaw;
    for (const dyaw of [0, 0.45, -0.45]) {
      this.device.yaw = start + dyaw;
      await new Promise((r) => setTimeout(r, 250));
      const img = splatGray(this.cloud.xyz, this.cloud.rgb, this.device, 1);
      out.push({ pixels: Array.from(img, (v) => (Number.isNaN(v) ? null : +v.toFixed(3))), dyaw, pitch: this.device.pitch });
    }
    this.device.yaw = start;
    return out;
  }

  setLocalized(est: Pose) {
    // registration = M_true · M_est⁻¹ : maps app frame → world (residual error = localization error)
    this.registration = poseMatrix(this.device).multiply(poseMatrix(est).invert());
    this.appRoot.matrix.copy(this.registration);
    this.appRoot.matrixWorldNeedsUpdate = true;
    this.appRoot.visible = true;
  }

  /** user_pose in the app frame, tracked after localization. */
  userPose(): Pose | null {
    if (!this.registration) return null;
    const m = this.registration.clone().invert().multiply(poseMatrix(this.device));
    const pos = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(pos, q, s);
    const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
    return { position: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)], yaw: +e.y.toFixed(3), pitch: +e.x.toFixed(3) };
  }

  localizationError(est: Pose): { meters: number; degrees: number } {
    const d = Math.hypot(est.position[0] - this.device.position[0], est.position[2] - this.device.position[2]);
    let a = Math.abs(((est.yaw - this.device.yaw) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
    return { meters: +d.toFixed(2), degrees: +((a * 180) / Math.PI).toFixed(1) };
  }

  // ---------------------------------------------------------------- picking (human select / specify)
  private ndc(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private toApp(v: THREE.Vector3): Vec3 {
    const p = this.registration ? v.clone().applyMatrix4(this.registration.clone().invert()) : v;
    return [+p.x.toFixed(2), +Math.max(0, p.y).toFixed(2), +p.z.toFixed(2)];
  }
  /** point on the live AR mesh (scanned points or ground) under the pointer, in world coordinates */
  private surfacePoint(e: PointerEvent): THREE.Vector3 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    this.raycaster.params.Points = { threshold: 0.08 };
    const hits = this.points ? this.raycaster.intersectObject(this.points) : [];
    const ray = this.raycaster.ray;
    const tg = ray.direction.y < -1e-4 ? -ray.origin.y / ray.direction.y : Infinity;
    const top = hits.find((h) => h.point.y > 0.15 && h.distance < tg - 0.3);
    // place on top of horizontal-ish surfaces of real objects only when they're low (benches, plinths)
    if (top && top.point.y < 1.2) return top.point.clone();
    return Number.isFinite(tg) && tg < 60 ? ray.at(tg, new THREE.Vector3()) : null;
  }
  private updateReticle(e: PointerEvent) {
    const p = this.surfacePoint(e);
    this.reticle.visible = !!p;
    if (p) this.reticle.position.set(...this.toApp(p));
  }
  private pick(e: PointerEvent): TapHit {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    if (!this.placing) {
      const hit = this.raycaster.intersectObject(this.virtualGroup, true)[0];
      if (hit) { let o: THREE.Object3D | null = hit.object; while (o && !o.userData.id) o = o.parent; if (o) return { objectId: o.userData.id }; }
    }
    const p = this.surfacePoint(e);
    return p ? { point: this.toApp(p) } : null;
  }
  setPlacing(on: boolean) { this.placing = on; this.reticle.visible = false; }

  // ---------------------------------------------------------------- ar_scene from scene_graph
  sync(graph: SceneGraph, assets: Map<string, Asset>, selectedId?: string | null) {
    const seen = new Set<string>();
    for (const n of graph.nodes.filter((x) => x.kind === 'virtual')) {
      const a = assets.get(n.assetId!);
      if (!a) continue;
      seen.add(n.id);
      let o = this.objects.get(n.id);
      if (!o || o.userData.assetId !== a.id) {
        if (o) this.virtualGroup.remove(o);
        o = buildAsset(a);
        o.userData = { id: n.id, assetId: a.id };
        this.virtualGroup.add(o);
        this.objects.set(n.id, o);
      }
      o.position.set(...n.position!);
      o.rotation.set(0, n.rotationY ?? 0, 0);
      o.scale.setScalar(n.scale ?? 1);
    }
    for (const [id, o] of this.objects) if (!seen.has(id)) { this.virtualGroup.remove(o); this.objects.delete(id); }
    this.drawGraph(graph);
    this.highlight(selectedId ? [selectedId] : [], '#4fb3a9', graph);
  }

  private drawGraph(graph: SceneGraph) {
    this.graphGroup.clear();
    this.graphGroup.visible = this.showGraph;
    for (const n of graph.nodes) {
      const box = new THREE.Box3(new THREE.Vector3(...n.bbox.min), new THREE.Vector3(...n.bbox.max));
      this.graphGroup.add(new THREE.Box3Helper(box, new THREE.Color(n.kind === 'real' ? '#ffffff' : '#f2b632')));
      const s = label(n.label);
      s.position.set((n.bbox.min[0] + n.bbox.max[0]) / 2, n.bbox.max[1] + 0.35, (n.bbox.min[2] + n.bbox.max[2]) / 2);
      this.graphGroup.add(s);
    }
  }
  setGraphVisible(v: boolean) { this.showGraph = v; this.graphGroup.visible = v; }

  highlight(ids: string[], color: string, graph: SceneGraph) {
    this.highlightGroup.clear();
    for (const id of ids) {
      const n = graph.nodes.find((x) => x.id === id);
      if (!n) continue;
      const box = new THREE.Box3(new THREE.Vector3(...n.bbox.min), new THREE.Vector3(...n.bbox.max)).expandByScalar(0.05);
      this.highlightGroup.add(new THREE.Box3Helper(box, new THREE.Color(color)));
    }
  }

  /** translucent previews of AI-proposed options (generated_meshes / placement_options / pose_update_options) */
  setGhosts(ghosts: Ghost[]) {
    this.ghostGroup.clear();
    for (const g of ghosts) {
      const o = buildAsset(g.asset, { opacity: 0.55, tint: g.color });
      o.position.set(...g.position);
      o.rotation.y = g.rotationY;
      o.scale.setScalar(g.scale);
      o.userData.key = g.key;
      const s = label(g.label, g.color);
      s.position.set(g.position[0], g.position[1] + g.asset.size[1] * g.scale + 0.4, g.position[2]);
      this.ghostGroup.add(o, s);
    }
  }
}

function label(text: string, bg = 'rgba(15,20,24,0.8)'): THREE.Sprite {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = '600 28px system-ui';
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  c.width = w; c.height = 44;
  ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(0, 0, w, 44, 10); ctx.fill();
  ctx.font = '600 28px system-ui'; ctx.fillStyle = bg.startsWith('#') ? '#111' : '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(text, 12, 23);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  s.scale.set((w / 44) * 0.35, 0.35, 1);
  s.renderOrder = 10;
  return s;
}

export { LOC_W, LOC_H };
