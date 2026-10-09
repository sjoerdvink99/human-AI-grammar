// The 3D viewport (tool: web-based 3D sketching, rendering and projection platform).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import type { CameraSnapshot, CanvasPlane, EditorMode, Scene, Stroke, StrokeRef, Vec2 } from '../types';
import { PX_PER_M, paintSize, planeMatrix, snapshotCamera } from '../tools/projection';
import { loadImage, rasterizeSvg } from '../tools/svgTools';

interface PlaneView {
  plane: CanvasPlane;
  group: THREE.Group;
  mesh: THREE.Mesh;
  fill: THREE.Mesh;
  frame: THREE.LineLoop;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  key: string;
}

export interface EngineCallbacks {
  onStroke(canvasId: string, stroke: Stroke): void;
  onStrokeClick(ref: StrokeRef | null, additive: boolean): void;
  onCanvasClick(canvasId: string | null): void;
  onTransformEnd(canvasId: string, position: [number, number, number], quaternion: [number, number, number, number]): void;
}

const BG = new THREE.Color('#dcd8cf');
const SEL_COLOR = '#ff7a00';

export class SceneEngine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  gizmo: TransformControls;
  private views = new Map<string, PlaneView>();
  private helpers = new THREE.Group();
  private sky: THREE.Mesh | null = null;
  private skySvg: string | null = null;
  private pathLine: THREE.Line | null = null;
  private mode: EditorMode = 'navigate';
  private brush = { color: '#1d1d1f', width: 0.02 };
  private selected = new Set<string>(); // strokeIds
  private selectedCanvas: string | null = null;
  private drawing: { view: PlaneView; stroke: Stroke } | null = null;
  private down: { x: number; y: number } | null = null;
  private raf = 0;
  private imgCache = new Map<string, HTMLImageElement>();
  private resizeObs: ResizeObserver;
  animating = false;

  constructor(private host: HTMLElement, private cb: EngineCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 2000);
    this.camera.position.set(0, 2.2, 9);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.5, 0);
    this.controls.enableDamping = true;
    this.controls.update();
    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setSize(0.8);
    this.gizmo.addEventListener('dragging-changed', (e: any) => {
      this.controls.enabled = !e.value;
      if (!e.value && this.gizmo.object) {
        const o = this.gizmo.object;
        const id = o.userData.canvasId as string;
        this.cb.onTransformEnd(id, o.position.toArray() as any, o.quaternion.toArray() as any);
      }
    });
    const gizmoHelper = (this.gizmo as any).getHelper?.() ?? this.gizmo;
    this.scene.add(gizmoHelper);
    this.scene.background = BG;
    const grid = new THREE.GridHelper(40, 40, 0x9a958a, 0xbdb8ad);
    this.helpers.add(grid);
    this.scene.add(this.helpers);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1));

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(host);
    this.resize();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (!this.animating) this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.gizmo.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  get aspect() {
    return this.camera.aspect;
  }

  setMode(mode: EditorMode) {
    this.mode = mode;
    this.controls.mouseButtons.LEFT = mode === 'draw' ? (null as any) : THREE.MOUSE.ROTATE;
    if (mode !== 'transform') this.gizmo.detach();
    else if (this.selectedCanvas) this.attachGizmo(this.selectedCanvas);
    this.renderer.domElement.style.cursor = mode === 'draw' ? 'crosshair' : mode === 'pick' ? 'cell' : 'default';
  }
  setGizmoMode(m: 'translate' | 'rotate' | 'scale') {
    this.gizmo.setMode(m === 'scale' ? 'translate' : m);
  }
  setBrush(color: string, width: number) {
    this.brush = { color, width };
  }
  setSelection(strokes: StrokeRef[], canvasId: string | null) {
    this.selected = new Set(strokes.map((s) => s.strokeId));
    this.selectedCanvas = canvasId;
    for (const v of this.views.values()) {
      v.key = ''; // force redraw (selection highlight)
      (v.frame.material as THREE.LineBasicMaterial).color.set(v.plane.id === canvasId ? SEL_COLOR : '#555');
    }
    if (this.mode === 'transform' && canvasId) this.attachGizmo(canvasId);
    this.syncTextures();
  }

  private attachGizmo(id: string) {
    const v = this.views.get(id);
    if (v) this.gizmo.attach(v.group);
  }

  // ---------- scene sync ----------
  setScene(scene: Scene) {
    const ids = new Set(scene.canvases.map((c) => c.id));
    for (const [id, v] of this.views) {
      if (!ids.has(id)) {
        if (this.gizmo.object === v.group) this.gizmo.detach();
        this.scene.remove(v.group);
        v.tex.dispose();
        this.views.delete(id);
      }
    }
    for (const p of scene.canvases) {
      let v = this.views.get(p.id);
      if (v && (v.plane.width !== p.width || v.plane.height !== p.height)) {
        this.scene.remove(v.group);
        this.views.delete(p.id);
        v = undefined;
      }
      if (!v) v = this.createView(p);
      v.plane = p;
      if (this.gizmo.object !== v.group || !(this.gizmo as any).dragging) {
        v.group.position.set(...p.position);
        v.group.quaternion.set(...p.quaternion);
      }
      (v.frame.material as THREE.LineBasicMaterial).color.set(p.id === this.selectedCanvas ? SEL_COLOR : '#555');
    }
    this.syncTextures();
    this.setSky(scene.sky?.svg ?? null);
  }

  private createView(p: CanvasPlane): PlaneView {
    const { w, h } = paintSize(p);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const geo = new THREE.PlaneGeometry(p.width, p.height);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide, alphaTest: 0.01 }));
    mesh.userData.canvasId = p.id;
    const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }));
    fill.renderOrder = -1;
    const hw = p.width / 2;
    const hh = p.height / 2;
    const frame = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-hw, -hh, 0), new THREE.Vector3(hw, -hh, 0), new THREE.Vector3(hw, hh, 0), new THREE.Vector3(-hw, hh, 0)]),
      new THREE.LineBasicMaterial({ color: '#555' }),
    );
    const group = new THREE.Group();
    group.userData.canvasId = p.id;
    group.add(fill, mesh, frame);
    this.scene.add(group);
    const v: PlaneView = { plane: p, group, mesh, fill, frame, canvas, tex, key: '' };
    this.views.set(p.id, v);
    return v;
  }

  private async syncTextures() {
    for (const v of this.views.values()) {
      const sel = v.plane.strokes.filter((s) => this.selected.has(s.id)).map((s) => s.id).join(',');
      const key = `${v.plane.strokes.length}|${v.plane.strokes.map((s) => s.id).join(',')}|${v.plane.paint?.length ?? 0}:${v.plane.paint?.slice(-32) ?? ''}|${sel}`;
      if (key === v.key && (v as any).strokesRef === v.plane.strokes) continue;
      v.key = key;
      (v as any).strokesRef = v.plane.strokes;
      await this.drawTexture(v);
    }
  }

  private async getImg(src: string) {
    let img = this.imgCache.get(src);
    if (!img) {
      img = await loadImage(src);
      if (this.imgCache.size > 40) this.imgCache.clear();
      this.imgCache.set(src, img);
    }
    return img;
  }

  private async drawTexture(v: PlaneView) {
    const p = v.plane;
    const paint = p.paint ? await this.getImg(p.paint) : null;
    const ctx = v.canvas.getContext('2d')!;
    ctx.clearRect(0, 0, v.canvas.width, v.canvas.height);
    if (paint) ctx.drawImage(paint, 0, 0, v.canvas.width, v.canvas.height);
    for (const s of p.strokes) this.drawStroke(ctx, v, s, this.selected.has(s.id));
    v.tex.needsUpdate = true;
  }

  private drawStroke(ctx: CanvasRenderingContext2D, v: PlaneView, s: Stroke, sel: boolean) {
    const W = v.canvas.width;
    const H = v.canvas.height;
    const p = v.plane;
    if (s.points.length < 1) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = sel ? SEL_COLOR : s.color;
    ctx.lineWidth = Math.max(1, (s.width * W) / p.width) * (sel ? 1.6 : 1);
    ctx.beginPath();
    s.points.forEach(([x, y], i) => {
      const px = (x / p.width + 0.5) * W;
      const py = (0.5 - y / p.height) * H;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (s.points.length === 1) ctx.lineTo((s.points[0][0] / p.width + 0.5) * W + 0.1, (0.5 - s.points[0][1] / p.height) * H);
    ctx.stroke();
  }

  // ---------- sky ----------
  async setSky(svg: string | null) {
    if (svg === this.skySvg) return;
    this.skySvg = svg;
    if (this.sky) {
      this.scene.remove(this.sky);
      this.sky = null;
    }
    if (!svg) {
      this.scene.background = BG;
      return;
    }
    const c = await rasterizeSvg(svg, 2048, 1024);
    if (svg !== this.skySvg) return;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.SphereGeometry(500, 64, 32);
    geo.scale(-1, 1, 1); // invert the sphere so the equirectangular map is seen (unmirrored) from inside
    const sphere = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, depthWrite: false }));
    sphere.renderOrder = -10;
    this.sky = sphere;
    this.scene.add(sphere);
  }

  // ---------- camera path ----------
  setPath(points: THREE.Vector3[] | null) {
    if (this.pathLine) {
      this.helpers.remove(this.pathLine);
      this.pathLine = null;
    }
    if (points && points.length > 1) {
      this.pathLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineDashedMaterial({ color: 0x2255ff, dashSize: 0.2, gapSize: 0.1 }));
      this.pathLine.computeLineDistances();
      this.helpers.add(this.pathLine);
    }
  }

  // ---------- camera ----------
  snapshot(): CameraSnapshot {
    return snapshotCamera(this.camera, this.controls.target);
  }

  restore(s: CameraSnapshot) {
    if (s.type !== 'perspective') return;
    this.camera.position.set(...s.position);
    this.camera.quaternion.set(...s.quaternion);
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const dist = s.target ? new THREE.Vector3(...s.target).distanceTo(this.camera.position) : 5;
    this.controls.target.copy(this.camera.position).addScaledVector(fwd, Math.max(0.5, dist));
    this.controls.update();
  }

  setPose(pos: THREE.Vector3, q: THREE.Quaternion) {
    this.camera.position.copy(pos);
    this.camera.quaternion.copy(q);
    this.camera.updateMatrixWorld();
  }

  /** A canvas pose in front of the current camera, facing it. */
  poseInFront(distance = 4): { position: [number, number, number]; quaternion: [number, number, number, number] } {
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const pos = this.camera.position.clone().addScaledVector(fwd, distance);
    return { position: pos.toArray() as any, quaternion: this.camera.quaternion.toArray() as any };
  }

  // ---------- rendering to images (tool translate) ----------
  /**
   * Render the scene from the current camera to a PNG (view_render, overlay_render, background_render).
   * only: render just these canvases; exclude: hide these canvases; white: white background, no sky.
   */
  renderImage(opts: { only?: string[]; exclude?: string[]; white?: boolean; maxWidth?: number } = {}) {
    const hidden: THREE.Object3D[] = [];
    const hide = (o: THREE.Object3D) => {
      if (o.visible) {
        o.visible = false;
        hidden.push(o);
      }
    };
    hide(this.helpers);
    const gh = (this.gizmo as any).getHelper?.() ?? this.gizmo;
    hide(gh);
    for (const v of this.views.values()) {
      hide(v.frame);
      hide(v.fill);
      if ((opts.only && !opts.only.includes(v.plane.id)) || opts.exclude?.includes(v.plane.id)) hide(v.group);
    }
    const bg = this.scene.background;
    if (opts.white) {
      this.scene.background = new THREE.Color('#ffffff');
      if (this.sky) hide(this.sky);
    }
    this.renderer.render(this.scene, this.camera);
    const src = this.renderer.domElement;
    const maxW = opts.maxWidth ?? 1024;
    const w = maxW;
    const h = Math.round(maxW / this.camera.aspect);
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d')!.drawImage(src, 0, 0, w, h);
    for (const o of hidden) o.visible = true;
    this.scene.background = bg;
    return { dataUrl: c.toDataURL('image/png'), width: w, height: h, camera: this.snapshot() };
  }

  canvasEl() {
    return this.renderer.domElement;
  }

  // ---------- pointer interaction ----------
  private ndc(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  private hitPlane(e: PointerEvent): { view: PlaneView; local: Vec2 } | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.ndc(e), this.camera);
    const meshes = [...this.views.values()].map((v) => v.fill);
    const hit = ray.intersectObjects(meshes, false)[0];
    if (!hit) return null;
    const view = [...this.views.values()].find((v) => v.fill === hit.object)!;
    const l = view.group.worldToLocal(hit.point.clone());
    return { view, local: [l.x, l.y] };
  }

  private planeLocal(view: PlaneView, e: PointerEvent): Vec2 | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.ndc(e), this.camera);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(view.group.quaternion);
    const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, view.group.position);
    const p = ray.ray.intersectPlane(pl, new THREE.Vector3());
    if (!p) return null;
    const l = view.group.worldToLocal(p);
    return [l.x, l.y];
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || (this.gizmo as any).dragging || this.animating) return;
    this.down = { x: e.clientX, y: e.clientY };
    if (this.mode === 'draw') {
      const hit = this.hitPlane(e);
      if (!hit) return;
      this.renderer.domElement.setPointerCapture(e.pointerId);
      this.drawing = {
        view: hit.view,
        stroke: { id: `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, points: [hit.local], color: this.brush.color, width: this.brush.width },
      };
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.drawing) return;
    const l = this.planeLocal(this.drawing.view, e);
    if (!l) return;
    const pts = this.drawing.stroke.points;
    const last = pts[pts.length - 1];
    if (Math.hypot(l[0] - last[0], l[1] - last[1]) < 0.004) return;
    pts.push(l);
    const v = this.drawing.view;
    const ctx = v.canvas.getContext('2d')!;
    this.drawStroke(ctx, v, { ...this.drawing.stroke, points: pts.slice(-2) }, false);
    v.tex.needsUpdate = true;
  };

  private onUp = (e: PointerEvent) => {
    if (this.drawing) {
      const { view, stroke } = this.drawing;
      this.drawing = null;
      if (stroke.points.length >= 2) this.cb.onStroke(view.plane.id, stroke);
      return;
    }
    if (!this.down || Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 4) return;
    this.down = null;
    if (this.mode === 'select') {
      this.cb.onStrokeClick(this.pickStroke(e), e.shiftKey);
      return;
    }
    const hit = this.hitPlane(e);
    if (this.mode === 'transform' && hit) this.attachGizmo(hit.view.plane.id);
    this.cb.onCanvasClick(hit?.view.plane.id ?? null);
  };

  /** Screen-space nearest stroke within 10 px. */
  private pickStroke(e: PointerEvent): StrokeRef | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    let best: StrokeRef | null = null;
    let bestD = 10;
    const v3 = new THREE.Vector3();
    for (const v of this.views.values()) {
      const m = planeMatrix(v.plane);
      for (const s of v.plane.strokes) {
        let prev: [number, number] | null = null;
        for (const [x, y] of s.points) {
          v3.set(x, y, 0).applyMatrix4(m).project(this.camera);
          const p: [number, number] = [((v3.x + 1) / 2) * r.width, ((1 - v3.y) / 2) * r.height];
          if (prev) {
            const d = segDist(mx, my, prev, p);
            if (d < bestD) {
              bestD = d;
              best = { canvasId: v.plane.id, strokeId: s.id };
            }
          }
          prev = p;
        }
      }
    }
    return best;
  }
}

function segDist(px: number, py: number, a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / l2));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

export { PX_PER_M };
