// The 3D room view (stand-in for the VR authoring application): renders layouts and wireframes,
// supports pointing at the floor (location), direct manipulation, catalog placement and floor drawing.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { Category, FurnitureItem, FurnitureSpec, Vec2, Wireframe, Workspace } from '../../shared/types.ts';
import { CATEGORIES } from '../../shared/types.ts';
import { clampToRoom } from '../../shared/geometry.ts';
import { buildFurniture, lights, renderToDataURL } from './furniture.ts';

export type Mode = 'select' | 'place' | 'draw';

export interface ViewCallbacks {
  onFloorClick(p: Vec2): void;
  onPlace(p: Vec2, rotation: number): void;
  onStrokeStart(): void;
  onStrokeEnd(points: Vec2[]): void;
  onSelectionChange(ids: string[]): void;
  onMoveFurniture(id: string, p: Vec2): void;
  onChangeWireframe(id: string, patch: Partial<Wireframe>): void;
}

const DEG = Math.PI / 180;
const catColor = (c: Category) => new THREE.Color().setHSL((CATEGORIES.indexOf(c) / CATEGORIES.length) * 0.9, 0.6, 0.5);

function labelTexture(text: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(0, 8, 256, 48);
  ctx.fillStyle = '#1b1b1b';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text.replace('_', ' '), 128, 33);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Build the static room shell. Walls are tagged so the live view can hide those facing the camera. */
function buildRoom(ws: Workspace, withWalls: boolean): THREE.Group {
  const g = new THREE.Group();
  const { width: W, depth: D, height: H } = ws.room;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: '#d9c7a7', roughness: 0.9 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; floor.name = 'floor';
  g.add(floor);
  const grid = new THREE.GridHelper(Math.max(W, D), Math.max(W, D) * 2, '#b8a98d', '#c9b99c');
  grid.position.y = 0.002; (grid.material as THREE.Material).transparent = true; (grid.material as THREE.Material).opacity = 0.35;
  grid.scale.set(W / Math.max(W, D), 1, D / Math.max(W, D));
  g.add(grid);
  if (withWalls) {
    const wallMat = new THREE.MeshStandardMaterial({ color: '#efeae2', roughness: 0.95, side: THREE.DoubleSide });
    const walls: [number, number, number, number, THREE.Vector3][] = [
      [W, 0, -D / 2, 0, new THREE.Vector3(0, 0, 1)], [W, 0, D / 2, Math.PI, new THREE.Vector3(0, 0, -1)],
      [D, -W / 2, 0, Math.PI / 2, new THREE.Vector3(1, 0, 0)], [D, W / 2, 0, -Math.PI / 2, new THREE.Vector3(-1, 0, 0)],
    ];
    for (const [len, x, z, ry, normal] of walls) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, H), wallMat);
      m.position.set(x, H / 2, z); m.rotation.y = ry; m.receiveShadow = true;
      m.userData.wallNormal = normal; m.name = 'wall';
      g.add(m);
    }
  } else {
    const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W, 0.01, D)), new THREE.LineBasicMaterial({ color: '#6d6253' }));
    g.add(edge);
  }
  return g;
}

function placeObject(obj: THREE.Object3D, p: Vec2, rotation: number) {
  obj.position.set(p.x, 0, p.z);
  obj.rotation.y = rotation * DEG;
}

function buildWireframe(wf: Wireframe, selected: boolean): THREE.Group {
  const g = new THREE.Group();
  const color = catColor(wf.type);
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(wf.w, wf.d), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: selected ? 0.55 : 0.35, depthWrite: false }));
  plane.rotation.x = -Math.PI / 2; plane.position.y = 0.01;
  g.add(plane);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(wf.w, wf.d)), new THREE.LineBasicMaterial({ color: selected ? '#ffffff' : color.clone().multiplyScalar(0.6) }));
  edges.rotation.x = -Math.PI / 2; edges.position.y = 0.015;
  g.add(edges);
  // front indicator (local +z edge)
  const front = new THREE.Mesh(new THREE.PlaneGeometry(wf.w, Math.min(0.06, wf.d * 0.2)), new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(0.5) }));
  front.rotation.x = -Math.PI / 2; front.position.set(0, 0.016, wf.d / 2 - Math.min(0.03, wf.d * 0.1));
  g.add(front);
  const lw = Math.max(0.5, Math.min(wf.w * 0.9, 1.2));
  const label = new THREE.Mesh(new THREE.PlaneGeometry(lw, lw / 4), new THREE.MeshBasicMaterial({ map: labelTexture(wf.type), transparent: true, depthWrite: false }));
  label.rotation.x = -Math.PI / 2; label.position.y = 0.02;
  // keep the label readable from the room's north side whatever the rectangle's rotation
  if (wf.rotation > 90 && wf.rotation <= 270) label.rotation.z = Math.PI;
  g.add(label);
  placeObject(g, { x: wf.x, z: wf.z }, wf.rotation);
  g.userData.wireframeId = wf.id;
  return g;
}

export class RoomView {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  private roomGroup = new THREE.Group();
  private furnitureGroup = new THREE.Group();
  private wireGroup = new THREE.Group();
  private marker: THREE.Group;
  private ghost: THREE.Group | null = null;
  private ghostRotation = 0;
  private ghostSpec: FurnitureSpec | null = null;
  private stroke: Vec2[] = [];
  private strokeLine: THREE.Line | null = null;
  private handle: THREE.Mesh;
  private ws: Workspace | null = null;
  private raycaster = new THREE.Raycaster();
  private floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private drag: null | { kind: 'move-furniture' | 'move-wire' | 'resize-wire'; id: string; obj: THREE.Object3D; offset: Vec2; anchor?: Vec2 } = null;
  private down: { x: number; y: number } | null = null;
  mode: Mode = 'select';
  selection = new Set<string>();

  constructor(private container: HTMLElement, private cb: ViewCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    container.appendChild(this.renderer.domElement);
    this.scene.background = new THREE.Color('#2a2d33');
    lights(this.scene);
    const shadowSun = new THREE.DirectionalLight('#fff6e8', 0.8);
    shadowSun.position.set(-2, 5, 2); shadowSun.castShadow = true;
    shadowSun.shadow.mapSize.set(1024, 1024);
    Object.assign(shadowSun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6 });
    this.scene.add(shadowSun);
    this.scene.add(this.roomGroup, this.wireGroup, this.furnitureGroup);

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.05, 100);
    this.camera.position.set(0, 4.2, 6.2);

    // Our pointer handler is registered before OrbitControls so it can disable orbiting on object hits.
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => this.onDown(e));
    el.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.controls = new OrbitControls(this.camera, el);
    this.controls.target.set(0, 0.5, 0);
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.enableDamping = true;

    this.marker = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.18, 32), new THREE.MeshBasicMaterial({ color: '#ff5a36', side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.02;
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 12), new THREE.MeshBasicMaterial({ color: '#ff5a36' }));
    cone.rotation.x = Math.PI; cone.position.y = 0.35;
    this.marker.add(ring, cone); this.marker.visible = false;
    this.scene.add(this.marker);

    this.handle = new THREE.Mesh(new THREE.SphereGeometry(0.07, 16, 12), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    this.handle.visible = false; this.handle.name = 'handle';
    this.scene.add(this.handle);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
    const loop = () => {
      this.controls.update();
      this.updateWallVisibility();
      const t = performance.now() / 1000;
      this.marker.children[1].position.y = 0.35 + Math.sin(t * 4) * 0.05;
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    loop();
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  private updateWallVisibility() {
    const cam = this.camera.position;
    this.roomGroup.children.forEach((m) => {
      const n = m.userData.wallNormal as THREE.Vector3 | undefined;
      if (!n) return;
      m.visible = cam.clone().sub(m.position).dot(n) > 0;
    });
  }

  // ---------- tool translate: workspace state -> rendered layout ----------
  render(ws: Workspace) {
    const roomChanged = !this.ws || this.ws.id !== ws.id || JSON.stringify(this.ws.room) !== JSON.stringify(ws.room);
    this.ws = structuredClone(ws);
    if (roomChanged) {
      this.roomGroup.clear();
      this.roomGroup.add(...buildRoom(ws, true).children);
    }
    this.furnitureGroup.clear();
    this.wireGroup.clear();
    const valid = new Set(ws.view === 'furnished' ? ws.furniture.map((f) => f.id) : ws.wireframes.map((w) => w.id));
    const before = this.selection.size;
    for (const id of [...this.selection]) if (!valid.has(id)) this.selection.delete(id);
    if (this.selection.size !== before) this.cb.onSelectionChange([...this.selection]);
    if (ws.view === 'furnished') {
      for (const f of ws.furniture) {
        const obj = buildFurniture(f);
        placeObject(obj, f.position, f.rotation);
        obj.userData.furnitureId = f.id;
        if (this.selection.has(f.id)) obj.add(this.selectionBox(f));
        this.furnitureGroup.add(obj);
      }
    } else {
      for (const w of ws.wireframes) this.wireGroup.add(buildWireframe(w, this.selection.has(w.id)));
    }
    this.updateHandle();
  }

  private selectionBox(f: FurnitureItem) {
    const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(f.size.w + 0.06, Math.max(f.size.h, 0.05) + 0.06, f.size.d + 0.06)), new THREE.LineBasicMaterial({ color: '#36a3ff' }));
    box.position.y = Math.max(f.size.h, 0.05) / 2;
    return box;
  }

  private updateHandle() {
    const ws = this.ws;
    const sel = [...this.selection];
    const wf = ws?.view === 'wireframe' && sel.length === 1 ? ws.wireframes.find((w) => w.id === sel[0]) : undefined;
    this.handle.visible = !!wf;
    if (wf) {
      const c = this.corner(wf, 1, 1);
      this.handle.position.set(c.x, 0.05, c.z);
    }
  }

  /** World position of a wireframe corner (sx, sz in {-1, 1}, local axes). */
  private corner(wf: Wireframe, sx: number, sz: number): Vec2 {
    const r = wf.rotation * DEG;
    const ex = { x: Math.cos(r), z: -Math.sin(r) }, ez = { x: Math.sin(r), z: Math.cos(r) };
    return { x: wf.x + ex.x * sx * wf.w / 2 + ez.x * sz * wf.d / 2, z: wf.z + ex.z * sx * wf.w / 2 + ez.z * sz * wf.d / 2 };
  }

  setSelection(ids: string[]) {
    this.selection = new Set(ids);
    if (this.ws) this.render(this.ws);
    this.cb.onSelectionChange(ids);
  }

  /** location: the spot in the room the user points at. */
  setLocation(p: Vec2 | null) {
    this.marker.visible = !!p;
    if (p) this.marker.position.set(p.x, 0, p.z);
  }

  setMode(mode: Mode, spec?: FurnitureSpec) {
    this.mode = mode;
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost = null; }
    this.ghostSpec = null;
    if (mode === 'place' && spec) {
      this.ghostSpec = spec;
      this.ghost = buildFurniture(spec);
      this.ghost.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) { m.material = (m.material as THREE.MeshStandardMaterial).clone(); (m.material as THREE.Material).transparent = true; (m.material as THREE.Material).opacity = 0.55; }
      });
      this.ghost.visible = false;
      this.scene.add(this.ghost);
    }
    this.renderer.domElement.style.cursor = mode === 'draw' ? 'crosshair' : mode === 'place' ? 'copy' : 'default';
  }

  rotateGhost(delta: number) { this.ghostRotation = (this.ghostRotation + delta + 360) % 360; if (this.ghost) this.ghost.rotation.y = this.ghostRotation * DEG; }

  topView() { this.camera.position.set(0, 8, 0.01); this.controls.target.set(0, 0, 0); }
  perspectiveView() { this.camera.position.set(0, 4.2, 6.2); this.controls.target.set(0, 0.5, 0); }

  // ---------- pointer interaction ----------
  private ndc(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }
  private floorPoint(e: PointerEvent): Vec2 | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.floorPlane, hit) || !this.ws) return null;
    const { width: W, depth: D } = this.ws.room;
    if (Math.abs(hit.x) > W / 2 || Math.abs(hit.z) > D / 2) return null;
    return { x: hit.x, z: hit.z };
  }
  private pick(e: PointerEvent, group: THREE.Object3D, key: string): { id: string; obj: THREE.Object3D } | null {
    this.raycaster.setFromCamera(this.ndc(e), this.camera);
    const hits = this.raycaster.intersectObjects(group.children, true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData[key]) o = o.parent;
      if (o) return { id: o.userData[key], obj: o };
    }
    return null;
  }

  private onDown(e: PointerEvent) {
    if (e.button !== 0 || !this.ws) return;
    this.down = { x: e.clientX, y: e.clientY };
    const p = this.floorPoint(e);
    if (this.mode === 'draw') {
      if (!p) return;
      this.controls.enabled = false;
      this.stroke = [p];
      this.drawStroke();
      this.cb.onStrokeStart();
      return;
    }
    if (this.mode === 'place') { this.controls.enabled = false; return; }
    // resize handle
    if (this.handle.visible) {
      this.raycaster.setFromCamera(this.ndc(e), this.camera);
      if (this.raycaster.intersectObject(this.handle).length) {
        const wf = this.ws.wireframes.find((w) => this.selection.has(w.id))!;
        this.drag = { kind: 'resize-wire', id: wf.id, obj: this.wireGroup.children.find((c) => c.userData.wireframeId === wf.id)!, offset: { x: 0, z: 0 }, anchor: this.corner(wf, -1, -1) };
        this.controls.enabled = false;
        return;
      }
    }
    const hit = this.ws.view === 'furnished' ? this.pick(e, this.furnitureGroup, 'furnitureId') : this.pick(e, this.wireGroup, 'wireframeId');
    if (hit) {
      this.controls.enabled = false;
      if (e.shiftKey) {
        const s = new Set(this.selection);
        s.has(hit.id) ? s.delete(hit.id) : s.add(hit.id);
        this.setSelection([...s]);
        return;
      }
      if (!this.selection.has(hit.id)) this.setSelection([hit.id]);
      const grabbed = (this.ws.view === 'furnished' ? this.furnitureGroup : this.wireGroup).children.find((c) => (c.userData.furnitureId ?? c.userData.wireframeId) === hit.id)!;
      const fp = p ?? { x: grabbed.position.x, z: grabbed.position.z };
      this.drag = { kind: this.ws.view === 'furnished' ? 'move-furniture' : 'move-wire', id: hit.id, obj: grabbed, offset: { x: grabbed.position.x - fp.x, z: grabbed.position.z - fp.z } };
    }
  }

  private onMove(e: PointerEvent) {
    if (!this.ws) return;
    const p = this.floorPoint(e);
    if (this.mode === 'place' && this.ghost && this.ghostSpec) {
      this.ghost.visible = !!p;
      if (p) {
        const c = clampToRoom(p, this.ghostSpec.size.w, this.ghostSpec.size.d, this.ghostRotation, this.ws.room);
        placeObject(this.ghost, c, this.ghostRotation);
      }
      return;
    }
    if (this.mode === 'draw' && this.stroke.length && p) {
      const last = this.stroke[this.stroke.length - 1];
      if (Math.hypot(p.x - last.x, p.z - last.z) > 0.03) { this.stroke.push(p); this.drawStroke(); }
      return;
    }
    if (!this.drag || !p) return;
    if (this.drag.kind === 'resize-wire') {
      const wf = this.ws.wireframes.find((w) => w.id === this.drag!.id)!;
      const patch = this.resizePatch(wf, p);
      this.wireGroup.remove(this.drag.obj);
      this.drag.obj = buildWireframe({ ...wf, ...patch }, true);
      this.wireGroup.add(this.drag.obj);
      this.handle.position.set(p.x, 0.05, p.z);
      return;
    }
    const target = { x: p.x + this.drag.offset.x, z: p.z + this.drag.offset.z };
    const item = this.drag.kind === 'move-furniture' ? this.ws.furniture.find((f) => f.id === this.drag!.id)! : null;
    const wf = this.drag.kind === 'move-wire' ? this.ws.wireframes.find((w) => w.id === this.drag!.id)! : null;
    const c = item ? clampToRoom(target, item.size.w, item.size.d, item.rotation, this.ws.room) : clampToRoom(target, wf!.w, wf!.d, wf!.rotation, this.ws.room);
    this.drag.obj.position.set(c.x, 0, c.z);
    this.handle.visible = false;
  }

  private resizePatch(wf: Wireframe, p: Vec2): Partial<Wireframe> {
    const a = this.drag!.anchor!;
    const r = wf.rotation * DEG;
    const ex = { x: Math.cos(r), z: -Math.sin(r) }, ez = { x: Math.sin(r), z: Math.cos(r) };
    const dx = p.x - a.x, dz = p.z - a.z;
    const w = Math.max(0.2, dx * ex.x + dz * ex.z), d = Math.max(0.2, dx * ez.x + dz * ez.z);
    return { w: +w.toFixed(2), d: +d.toFixed(2), x: a.x + ex.x * w / 2 + ez.x * d / 2, z: a.z + ex.z * w / 2 + ez.z * d / 2 };
  }

  private onUp(e: PointerEvent) {
    if (!this.ws || e.button !== 0) return;
    const wasClick = this.down && Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) < 5;
    this.down = null;
    this.controls.enabled = true;
    if (this.mode === 'draw' && this.stroke.length) {
      const pts = this.stroke;
      this.stroke = [];
      this.cb.onStrokeEnd(pts);
      return;
    }
    if (this.drag) {
      const d = this.drag;
      this.drag = null;
      if (d.kind === 'move-furniture') this.cb.onMoveFurniture(d.id, { x: d.obj.position.x, z: d.obj.position.z });
      else if (d.kind === 'move-wire') this.cb.onChangeWireframe(d.id, { x: d.obj.position.x, z: d.obj.position.z });
      else {
        const wf = this.ws.wireframes.find((w) => w.id === d.id)!;
        const p = this.floorPoint(e) ?? { x: this.handle.position.x, z: this.handle.position.z };
        this.cb.onChangeWireframe(d.id, this.resizePatch(wf, p));
      }
      return;
    }
    if (!wasClick || (e.target as HTMLElement) !== this.renderer.domElement) return;
    const p = this.floorPoint(e);
    if (this.mode === 'place') {
      if (p && this.ghostSpec) this.cb.onPlace(clampToRoom(p, this.ghostSpec.size.w, this.ghostSpec.size.d, this.ghostRotation, this.ws.room), this.ghostRotation);
      return;
    }
    if (!e.shiftKey && this.selection.size) this.setSelection([]);
    if (p) this.cb.onFloorClick(p);
  }

  private drawStroke() {
    if (this.strokeLine) { this.scene.remove(this.strokeLine); this.strokeLine.geometry.dispose(); }
    if (!this.stroke.length) { this.strokeLine = null; return; }
    const geo = new THREE.BufferGeometry().setFromPoints(this.stroke.map((p) => new THREE.Vector3(p.x, 0.03, p.z)));
    this.strokeLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: '#ff5a36' }));
    this.scene.add(this.strokeLine);
  }
  clearStroke() { this.stroke = []; this.drawStroke(); }

  // ---------- workspace miniature ----------
  miniature(ws: Workspace, w = 150, h = 110): string {
    const s = new THREE.Scene();
    s.background = new THREE.Color('#3a3e46');
    lights(s);
    s.add(buildRoom(ws, false));
    if (ws.view === 'furnished') for (const f of ws.furniture) { const o = buildFurniture(f); placeObject(o, f.position, f.rotation); s.add(o); }
    else for (const wf of ws.wireframes) s.add(buildWireframe(wf, false));
    const half = Math.max(ws.room.width / 2 * h / w, ws.room.depth / 2) * 1.1;
    const cam = new THREE.OrthographicCamera(-half * w / h, half * w / h, half, -half, 0.1, 50);
    cam.position.set(0, 10, 0); cam.up.set(0, 0, -1); cam.lookAt(0, 0, 0);
    return renderToDataURL(s, cam, w, h);
  }
}
