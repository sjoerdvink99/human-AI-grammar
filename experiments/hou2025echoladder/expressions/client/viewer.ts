// Main 3D view: owns the scene artifact's rendering and process 7 (select object → modify directly).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { getAsset } from '../shared/assets';
import type { Scene, SceneObject } from '../shared/types';
import { buildAssetGroup } from './assetMesh';

export interface ViewerCallbacks {
  onSelect(objectId: string | null): void; // object_selection_1
  onModify(objectId: string, patch: Partial<SceneObject>): void; // [human modify] → scene_3
}

export class Viewer {
  private renderer: THREE.WebGLRenderer;
  private three = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private orbit: OrbitControls;
  private gizmo: TransformControls;
  private groups = new Map<string, THREE.Group>();
  private highlight = new Set<string>();
  private boxHelpers: THREE.BoxHelper[] = [];
  selectedId: string | null = null;

  constructor(private el: HTMLElement, private cb: ViewerCallbacks) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.setPixelRatio(window.devicePixelRatio);
    el.appendChild(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
    this.camera.position.set(0, 5.5, 8);
    this.three.background = new THREE.Color('#dfe6ee');
    this.three.add(new THREE.HemisphereLight(0xffffff, 0x666677, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(4, 8, 6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = sun.shadow.camera.bottom = -12;
    sun.shadow.camera.right = sun.shadow.camera.top = 12;
    this.three.add(sun);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: '#c9c3b8' }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    this.three.add(floor);
    this.three.add(new THREE.GridHelper(20, 20, 0x888888, 0xaaaaaa));

    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.target.set(0, 0, 0);
    this.orbit.maxPolarAngle = Math.PI / 2 - 0.05;
    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.addEventListener('dragging-changed', (e: any) => {
      this.orbit.enabled = !e.value;
      if (!e.value) this.commitGizmo();
    });
    this.gizmo.addEventListener('objectChange', () => this.constrainGizmo());
    this.three.add(this.gizmo.getHelper());
    this.setMode('translate');

    // [human select] on the medium itself: click an object in the view
    let down = { x: 0, y: 0 };
    this.renderer.domElement.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || this.gizmo.dragging) return;
      this.cb.onSelect(this.pick(e));
    });
    new ResizeObserver(() => this.resize()).observe(el);
    this.resize();
    this.renderer.setAnimationLoop(() => {
      this.boxHelpers.forEach((b) => b.update());
      this.renderer.render(this.three, this.camera);
    });
  }

  setMode(mode: 'translate' | 'rotate' | 'scale') {
    this.gizmo.setMode(mode);
    this.gizmo.showX = mode !== 'rotate';
    this.gizmo.showZ = mode !== 'rotate';
    this.gizmo.showY = mode !== 'translate';
    if (mode === 'scale') { this.gizmo.showX = false; this.gizmo.showZ = false; this.gizmo.showY = true; }
  }

  private constrainGizmo() {
    const g = this.gizmo.object;
    if (!g) return;
    g.position.y = Math.max(0, g.position.y);
    if (this.gizmo.mode === 'scale') g.scale.setScalar(Math.min(10, Math.max(0.1, g.scale.y)));
  }

  private commitGizmo() {
    const g = this.gizmo.object;
    if (!g || !this.selectedId) return;
    this.cb.onModify(this.selectedId, {
      position: [g.position.x, g.position.y, g.position.z],
      rotationY: THREE.MathUtils.radToDeg(g.rotation.y),
      scale: g.scale.x,
    });
  }

  private pick(e: PointerEvent): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObjects([...this.groups.values()], true);
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object;
      while (o && !o.userData.objectId) o = o.parent;
      if (o) return o.userData.objectId;
    }
    return null;
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.el;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Re-render the scene artifact. */
  render(scene: Scene) {
    for (const [id, g] of this.groups) { this.three.remove(g); this.groups.delete(id); }
    for (const o of scene.objects) {
      const asset = getAsset(o.assetId);
      if (!asset) continue;
      const g = buildAssetGroup(asset, o.color);
      g.position.set(...o.position);
      g.rotation.y = THREE.MathUtils.degToRad(o.rotationY);
      g.scale.setScalar(o.scale);
      g.userData.objectId = o.id;
      this.three.add(g);
      this.groups.set(o.id, g);
    }
    this.select(this.selectedId && this.groups.has(this.selectedId) ? this.selectedId : null);
    this.setHighlight([...this.highlight]);
  }

  select(id: string | null) {
    this.selectedId = id;
    const g = id ? this.groups.get(id) : undefined;
    if (g) this.gizmo.attach(g); else this.gizmo.detach();
    this.refreshHelpers();
  }

  /** Highlight objects targeted by a hovered suggestion widget. */
  setHighlight(ids: string[]) {
    this.highlight = new Set(ids);
    this.refreshHelpers();
  }

  private refreshHelpers() {
    this.boxHelpers.forEach((b) => { this.three.remove(b); b.dispose(); });
    this.boxHelpers = [];
    const add = (id: string, color: number) => {
      const g = this.groups.get(id);
      if (!g) return;
      const b = new THREE.BoxHelper(g, color);
      this.three.add(b);
      this.boxHelpers.push(b);
    };
    if (this.selectedId) add(this.selectedId, 0x1e88e5);
    this.highlight.forEach((id) => add(id, 0xff9800));
  }
}
