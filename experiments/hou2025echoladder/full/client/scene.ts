// `scene`: the VR scene being authored — state plus its three.js realisation.
// Also hosts the tool steps that read the scene: renderTopView (scene -> scene_view) and
// extractObjectParameters (scene -> object_parameters), and tool execute (apply / undo).
import * as THREE from 'three';
import { ASSET_BY_ID } from '../shared/assets';
import { applyActions, newObjectId, undoRecord, type ApplyRecord } from '../shared/sceneOps';
import type { Action, ObjectParameters, SceneObject, SceneState } from '../shared/types';
import { buildAsset, disposeObject } from './assetBuilder';
import { renderToCanvas } from './snapshot';

const D2R = Math.PI / 180;

export const DEFAULT_SCENE: SceneState = {
  room: { width: 6, depth: 5, height: 2.8 },
  objects: [
    { id: 'sofa_1', assetId: 'm05', name: 'sofa', position: [0, 0, -2.0], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#7a8b6f', material: 'fabric' },
    { id: 'coffee_table_1', assetId: 'm08', name: 'coffee table', position: [0, 0, -0.9], rotation: [0, 0, 0], scale: [1, 1, 1], color: '#5d4037', material: 'wood' },
    { id: 'tv_1', assetId: 'm26', name: 'television', position: [0, 0, 2.2], rotation: [0, 180, 0], scale: [1, 1, 1], color: '#111111', material: 'glossy' },
  ],
};

export class SceneManager {
  readonly root = new THREE.Group(); // holds scene objects only
  readonly env = new THREE.Group(); // room, lights
  state: SceneState;
  private meshes = new Map<string, THREE.Group>();
  private listeners: (() => void)[] = [];

  constructor(
    readonly three: THREE.Scene,
    initial: SceneState,
  ) {
    this.state = structuredClone(initial);
    three.add(this.env, this.root);
    this.buildRoom();
    this.sync();
  }

  onChange(fn: () => void) {
    this.listeners.push(fn);
  }
  private changed() {
    this.sync();
    this.listeners.forEach((f) => f());
  }

  load(state: SceneState) {
    this.state = structuredClone(state);
    this.env.clear();
    this.buildRoom();
    this.changed();
  }

  private buildRoom() {
    const { width, depth, height } = this.state.room;
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshStandardMaterial({ color: '#c8b89a', roughness: 0.9 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    floor.name = 'floor';
    this.env.add(floor);
    // Walls rendered from inside only (BackSide), so the camera can look in from outside.
    const walls = new THREE.Mesh(
      new THREE.BoxGeometry(width, height, depth),
      new THREE.MeshStandardMaterial({ color: '#eae6df', side: THREE.BackSide, roughness: 1 }),
    );
    walls.position.y = height / 2 - 0.01; // bottom face sits just under the floor
    walls.receiveShadow = true;
    walls.name = 'walls';
    this.env.add(walls);
    this.env.add(new THREE.HemisphereLight('#ffffff', '#8d7f6a', 1.2));
    const sun = new THREE.DirectionalLight('#fff6e8', 1.6);
    sun.position.set(2, height - 0.1, 1.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -width, right: width, top: depth, bottom: -depth });
    this.env.add(sun);
  }

  /** Reconcile three.js objects with state (rebuilds an object when asset/colour/material change). */
  private sync() {
    const live = new Set(this.state.objects.map((o) => o.id));
    for (const [id, g] of this.meshes) {
      if (!live.has(id)) {
        this.root.remove(g);
        disposeObject(g);
        this.meshes.delete(id);
      }
    }
    for (const o of this.state.objects) {
      let g = this.meshes.get(o.id);
      const key = `${o.assetId}|${o.color}|${o.material}`;
      if (!g || g.userData.key !== key) {
        if (g) {
          this.root.remove(g);
          disposeObject(g);
        }
        const def = ASSET_BY_ID.get(o.assetId);
        if (!def) continue;
        g = buildAsset(def, o.color, o.material);
        g.userData = { objectId: o.id, key };
        g.traverse((c) => (c.userData.objectId = o.id));
        this.root.add(g);
        this.meshes.set(o.id, g);
      }
      g.position.set(...o.position);
      g.rotation.set(o.rotation[0] * D2R, o.rotation[1] * D2R, o.rotation[2] * D2R);
      g.scale.set(...o.scale);
    }
  }

  get(id: string) {
    return this.state.objects.find((o) => o.id === id);
  }
  meshOf(id: string) {
    return this.meshes.get(id);
  }

  updateObject(id: string, patch: Partial<SceneObject>) {
    const o = this.get(id);
    if (!o) return;
    Object.assign(o, structuredClone(patch));
    if (o.position[1] < 0) o.position[1] = 0;
    this.changed();
  }

  /** Copy a three.js object's transform back into state (after gizmo or VR grab edits). */
  commitTransform(id: string) {
    const g = this.meshes.get(id);
    if (!g) return;
    const r = (x: number) => Math.round(x * 1000) / 1000;
    this.updateObject(id, {
      position: [r(g.position.x), r(Math.max(0, g.position.y)), r(g.position.z)],
      rotation: [r(g.rotation.x / D2R), r(g.rotation.y / D2R), r(g.rotation.z / D2R)],
      scale: [r(g.scale.x), r(g.scale.y), r(g.scale.z)],
    });
  }

  removeObject(id: string) {
    this.state.objects = this.state.objects.filter((o) => o.id !== id);
    this.changed();
  }

  /** Process 8 [tool execute]: insert a library asset. */
  addAsset(assetId: string, name: string, position: [number, number, number]): string {
    const def = ASSET_BY_ID.get(assetId)!;
    const id = newObjectId(this.state, name);
    this.state.objects.push({ id, assetId, name, position, rotation: [0, 0, 0], scale: [1, 1, 1], color: def.defaultColor, material: 'matte' });
    this.changed();
    return id;
  }

  /** Process 4 [tool execute]: apply a suggestion's actions. */
  execute(actions: Action[]): ApplyRecord {
    const rec = applyActions(this.state, actions, (id) => ({ color: ASSET_BY_ID.get(id)?.defaultColor ?? '#cccccc' }));
    this.changed();
    return rec;
  }

  /** Process 6 [tool execute]: reverse one suggestion's modifications only. */
  undo(rec: ApplyRecord): string[] {
    const notes = undoRecord(this.state, rec);
    this.changed();
    return notes;
  }

  /** [tool extract] scene -> object_parameters */
  extractObjectParameters(): ObjectParameters[] {
    return this.state.objects.map((o) => {
      const g = this.meshes.get(o.id);
      const size = g ? new THREE.Box3().setFromObject(g).getSize(new THREE.Vector3()) : new THREE.Vector3();
      const r = (x: number) => Math.round(x * 100) / 100;
      return { ...structuredClone(o), size: [r(size.x), r(size.y), r(size.z)] };
    });
  }

  /** [tool translate] scene -> scene_view: orthographic top-down render with a 1 m grid and id labels. */
  renderTopView(px = 768): string {
    const { width, depth, height } = this.state.room;
    const margin = 0.3;
    const aspect = (width + 2 * margin) / (depth + 2 * margin);
    const w = aspect >= 1 ? px : Math.round(px * aspect);
    const h = aspect >= 1 ? Math.round(px / aspect) : px;
    const cam = new THREE.OrthographicCamera(-width / 2 - margin, width / 2 + margin, depth / 2 + margin, -depth / 2 - margin, 0.1, 50);
    cam.position.set(0, height + 10, 0);
    cam.up.set(0, 0, -1); // -z (back wall) at the top of the image
    cam.lookAt(0, 0, 0);
    const grid = new THREE.GridHelper(Math.max(width, depth), Math.max(width, depth), '#777777', '#aaaaaa');
    grid.position.y = 0.002;
    const temp = new THREE.Scene();
    temp.background = new THREE.Color('#ffffff');
    temp.add(grid);
    // Render the real scene graph (without moving it) by temporarily re-parenting env + root.
    const parent = this.env.parent!;
    temp.add(this.env, this.root);
    const canvas = renderToCanvas(temp, cam, w, h);
    parent.add(this.env, this.root);
    const ctx = canvas.getContext('2d')!;
    const toPx = (x: number, z: number) => [((x + width / 2 + margin) / (width + 2 * margin)) * w, ((z + depth / 2 + margin) / (depth + 2 * margin)) * h];
    ctx.font = 'bold 13px sans-serif';
    ctx.textAlign = 'center';
    for (const o of this.state.objects) {
      const [x, y] = toPx(o.position[0], o.position[2]);
      const tw = ctx.measureText(o.id).width + 6;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(x - tw / 2, y - 9, tw, 16);
      ctx.fillStyle = '#c00';
      ctx.fillText(o.id, x, y + 4);
    }
    ctx.fillStyle = '#333';
    ctx.font = '12px sans-serif';
    ctx.fillText('back wall (−z)', w / 2, 12);
    ctx.fillText('front (+z)', w / 2, h - 3);
    return canvas.toDataURL('image/png');
  }
}
