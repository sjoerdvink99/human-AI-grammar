// Imperative three.js view of (scene: artifact spatial). React wraps it in ScenePanel.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { CameraView, Canvas3D, PlacedStroke, Scene, ScenePoint, Vec3 } from '../state/types';
import type { CameraPath } from '../tools/camera';
import { svgToCanvas } from '../tools/svg';

export type ViewerMode = 'orbit' | 'pick-point';

export interface ViewerCallbacks {
  onSelectCanvas?: (id: string | null) => void;
  onPickPoint?: (p: ScenePoint) => void;
  onCanvasTransform?: (id: string, position: Vec3, rotation: Vec3) => void;
}

export class SceneViewer {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(55, 1, 0.05, 2000);
  controls: OrbitControls;
  transform: TransformControls;
  mode: ViewerMode = 'orbit';
  private root = new THREE.Group();
  private sky: THREE.Mesh;
  private ground: THREE.Mesh;
  private textureCache = new Map<string, Promise<THREE.Texture>>();
  private canvasMeshes = new Map<string, THREE.Mesh>();
  private disposed = false;
  private touring = false;
  private ro: ResizeObserver;
  private down: { x: number; y: number } | null = null;

  constructor(private host: HTMLElement, private cb: ViewerCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#eef1f5');
    this.camera.position.set(0, 2.2, 7);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1, 0);
    this.controls.update();

    this.transform = new TransformControls(this.camera, this.renderer.domElement);
    this.transform.setSize(0.8);
    this.transform.addEventListener('dragging-changed', (e: any) => {
      this.controls.enabled = !e.value;
      if (!e.value && this.transform.object) {
        const o = this.transform.object;
        this.cb.onCanvasTransform?.(o.userData.canvasId, [o.position.x, o.position.y, o.position.z], [o.rotation.x, o.rotation.y, o.rotation.z]);
      }
    });
    this.scene.add(this.transform.getHelper());

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 2.2));
    const grid = new THREE.GridHelper(40, 20, 0xb8bec8, 0xd3d8df);
    this.scene.add(grid);
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ visible: false }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.userData.kind = 'ground';
    this.scene.add(this.ground);
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), new THREE.MeshBasicMaterial({ side: THREE.BackSide, visible: false }));
    this.scene.add(this.sky);
    this.scene.add(this.root);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => (this.down = { x: e.clientX, y: e.clientY }));
    el.addEventListener('pointerup', (e) => this.onClick(e));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const loop = () => {
      if (this.disposed) return;
      if (!this.touring) this.controls.update();
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    loop();
  }

  dispose() {
    this.disposed = true;
    this.ro.disconnect();
    this.transform.dispose();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private resize() {
    const w = this.host.clientWidth || 1, h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private onClick(e: PointerEvent) {
    if (!this.down || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return;
    if ((this.transform as any).dragging) return;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const targets = [...this.root.children, this.ground];
    const hits = ray.intersectObjects(targets, true).filter((h) => h.object.visible || h.object === this.ground);
    if (this.mode === 'pick-point') {
      const h = hits[0];
      if (!h) return;
      const n = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
      this.cb.onPickPoint?.({ point: [h.point.x, h.point.y, h.point.z], normal: [n.x, n.y, n.z], eye: [this.camera.position.x, this.camera.position.y, this.camera.position.z] });
      return;
    }
    const canvasHit = hits.find((h) => h.object.userData.canvasId);
    this.cb.onSelectCanvas?.(canvasHit ? canvasHit.object.userData.canvasId : null);
  }

  private marker?: THREE.Mesh;

  /** show the picked image_target / segment_target */
  setMarker(p: Vec3 | null) {
    if (!this.marker) {
      this.marker = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: 0xe0452f, depthTest: false }));
      this.marker.renderOrder = 10;
      this.scene.add(this.marker);
    }
    this.marker.visible = !!p;
    if (p) this.marker.position.set(...p);
  }

  /** Camera view for the square render frame centred in the viewport (vertical fov adjusted if the viewport is portrait). */
  getFrameView(name = 'view'): CameraView {
    const v = this.getCameraView(name);
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (h > w) v.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(v.fov) / 2) * (w / h)));
    return v;
  }

  getCameraView(name = 'view'): CameraView {
    const p = this.camera.position, t = this.controls.target;
    return { id: `cam_${Date.now().toString(36)}`, name, position: [p.x, p.y, p.z], target: [t.x, t.y, t.z], fov: this.camera.fov };
  }

  setCameraView(v: CameraView) {
    this.camera.position.set(...v.position);
    this.controls.target.set(...v.target);
    this.camera.fov = v.fov;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  private texture(key: string, make: () => Promise<HTMLCanvasElement>): Promise<THREE.Texture> {
    let t = this.textureCache.get(key);
    if (!t) {
      t = make().then((c) => {
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        return tex;
      });
      this.textureCache.set(key, t);
      if (this.textureCache.size > 300) this.textureCache.delete(this.textureCache.keys().next().value!);
    }
    return t;
  }

  /** Rebuild the 3D objects from the scene state. */
  setData(scene: Scene, selectedCanvasId: string | null, showGizmo: boolean, gizmoMode: 'translate' | 'rotate') {
    this.transform.detach();
    this.root.clear();
    this.canvasMeshes.clear();
    for (const c of scene.canvases) {
      const strokes = scene.strokes.filter((s) => s.canvasId === c.id && !s.hidden);
      const mesh = this.canvasMesh(c, strokes, c.id === selectedCanvasId);
      this.root.add(mesh);
      this.canvasMeshes.set(c.id, mesh);
    }
    for (const b of scene.billboards) {
      const mat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, alphaTest: 0.02 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(b.width, b.height), mat);
      mesh.position.set(...b.position);
      mesh.rotation.set(...b.rotation);
      mesh.userData.billboardId = b.id;
      this.texture(`svg:${b.svg.length}:${hash(b.svg)}`, () => svgToCanvas(b.svg, 1024)).then((t) => { mat.map = t; mat.needsUpdate = true; });
      this.root.add(mesh);
    }
    const skyMat = this.sky.material as THREE.MeshBasicMaterial;
    if (scene.sky) {
      const svg = scene.sky;
      this.texture(`sky:${hash(svg)}`, () => svgToCanvas(svg, 2048)).then((t) => {
        skyMat.map = t; skyMat.visible = true; skyMat.needsUpdate = true;
        this.scene.background = null;
      });
    } else {
      skyMat.visible = false;
      this.scene.background = new THREE.Color('#eef1f5');
    }
    const sel = selectedCanvasId ? this.canvasMeshes.get(selectedCanvasId) : undefined;
    if (sel && showGizmo) {
      this.transform.setMode(gizmoMode);
      this.transform.attach(sel);
    }
  }

  private canvasMesh(c: Canvas3D, strokes: PlacedStroke[], selected: boolean): THREE.Mesh {
    const mat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(c.size, c.size), mat);
    mesh.position.set(...c.position);
    mesh.rotation.set(...c.rotation);
    mesh.userData.canvasId = c.id;
    const key = `canvas:${c.id}:${c.overlay ? 1 : 0}:${hash(JSON.stringify(strokes))}`;
    this.texture(key, async () => drawStrokes(strokes, !c.overlay)).then((t) => { mat.map = t; mat.needsUpdate = true; });
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(c.size, c.size)),
      new THREE.LineBasicMaterial({ color: selected ? 0x2f6fed : c.overlay ? 0xd08a2e : 0x8a93a3 }),
    );
    edges.raycast = () => {};
    mesh.add(edges);
    return mesh;
  }

  /** P19 [tool execute]: camera_path -> tour (animate the camera along the path, recording the canvas as WebM). */
  async playTour(path: CameraPath, durationMs: number, record: boolean): Promise<Blob | null> {
    const saved = this.getCameraView();
    this.touring = true;
    this.transform.detach();
    let recorder: MediaRecorder | null = null;
    const chunks: Blob[] = [];
    if (record && typeof MediaRecorder !== 'undefined') {
      const stream = this.renderer.domElement.captureStream(30);
      const mime = ['video/webm;codecs=vp9', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
      recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      recorder.start(100);
    }
    const n = path.positions.length;
    await new Promise<void>((resolve) => {
      const start = performance.now();
      const step = () => {
        const t = Math.min(1, (performance.now() - start) / durationMs);
        const i = Math.min(n - 1, Math.floor(t * (n - 1)));
        this.camera.position.set(...path.positions[i]);
        this.camera.fov = path.fovs[i];
        this.camera.updateProjectionMatrix();
        this.camera.lookAt(...path.targets[i]);
        if (t < 1 && !this.disposed) requestAnimationFrame(step);
        else resolve();
      };
      step();
    });
    let blob: Blob | null = null;
    if (recorder) {
      await new Promise<void>((res) => { recorder!.onstop = () => res(); recorder!.stop(); });
      blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
    }
    this.touring = false;
    this.setCameraView(saved);
    return blob;
  }
}

/** Draw placed strokes (uv) onto a 2D canvas used as the canvas plane's texture. */
export function drawStrokes(strokes: PlacedStroke[], tinted: boolean, size = 1024): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  if (tinted) { g.fillStyle = 'rgba(255,255,255,0.45)'; g.fillRect(0, 0, size, size); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const s of strokes) {
    g.strokeStyle = s.color;
    g.lineWidth = s.width * (size / 512);
    g.beginPath();
    s.points.forEach(([u, v], i) => (i ? g.lineTo(u * size, v * size) : g.moveTo(u * size, v * size)));
    g.stroke();
  }
  return c;
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}
