// Process 7 — Manually Modify Scene Objects (desktop).
// [human select] scene -> object_selection : click an object in the viewport.
// [human modify] -> scene_3 : transform gizmo, inspector fields (position, rotation, scale, colour, material), delete.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { MATERIALS, type MaterialKind, type Vec3 } from '../shared/types';
import type { SceneManager } from './scene';
import { emit, store } from './store';

export class Editor {
  readonly gizmo: TransformControls;
  private box = new THREE.BoxHelper(new THREE.Object3D(), '#ffb300');
  private ray = new THREE.Raycaster();
  private downAt: [number, number] | null = null;

  constructor(
    private scene: SceneManager,
    private camera: THREE.PerspectiveCamera,
    private dom: HTMLElement,
    orbit: OrbitControls,
  ) {
    this.gizmo = new TransformControls(camera, dom);
    this.gizmo.setSize(0.8);
    scene.three.add(this.gizmo.getHelper());
    this.box.visible = false;
    scene.three.add(this.box);
    this.gizmo.addEventListener('dragging-changed', (e) => {
      orbit.enabled = !e.value;
      if (!e.value && store.selectedObjectId) scene.commitTransform(store.selectedObjectId);
    });
    this.gizmo.addEventListener('objectChange', () => this.box.update());
    dom.addEventListener('pointerdown', (e) => (this.downAt = [e.clientX, e.clientY]));
    dom.addEventListener('pointerup', (e) => {
      if (!this.downAt || Math.hypot(e.clientX - this.downAt[0], e.clientY - this.downAt[1]) > 4) return;
      if (this.gizmo.dragging) return;
      this.pick(e);
    });
    window.addEventListener('keydown', (e) => {
      if ((e.target as HTMLElement).closest('input,textarea,select')) return;
      if (e.key === 'w') this.gizmo.setMode('translate');
      if (e.key === 'e') this.gizmo.setMode('rotate');
      if (e.key === 'r') this.gizmo.setMode('scale');
      if (e.key === 'Escape') this.select(null);
      if ((e.key === 'Delete' || e.key === 'Backspace') && store.selectedObjectId) this.deleteSelected();
    });
    scene.onChange(() => this.refresh());
  }

  private pick(e: PointerEvent) {
    const r = this.dom.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const hit = this.ray.intersectObject(this.scene.root, true).find((h) => h.object.userData.objectId);
    this.select(hit ? (hit.object.userData.objectId as string) : null);
  }

  /** object_selection */
  select(id: string | null) {
    store.selectedObjectId = id;
    this.refresh();
    emit();
  }

  refresh() {
    const id = store.selectedObjectId;
    const mesh = id ? this.scene.meshOf(id) : undefined;
    if (!mesh) {
      if (id) store.selectedObjectId = null;
      this.gizmo.detach();
      this.box.visible = false;
      return;
    }
    if (this.gizmo.object !== mesh) this.gizmo.attach(mesh);
    this.box.setFromObject(mesh);
    this.box.visible = true;
  }

  deleteSelected() {
    const id = store.selectedObjectId;
    if (!id) return;
    store.selectedObjectId = null;
    this.scene.removeObject(id);
    emit();
  }
}

/** Inspector panel for the selected object (desktop). */
export function renderInspector(el: HTMLElement, scene: SceneManager, editor: Editor) {
  const id = store.selectedObjectId;
  const o = id ? scene.get(id) : undefined;
  if (!o) {
    el.innerHTML = `<p class="muted">Click an object in the scene to select it. Keys: W move · E rotate · R scale · Del delete · Esc deselect.</p>`;
    el.dataset.for = '';
    return;
  }
  // Avoid clobbering a field the user is typing in.
  if (el.dataset.for === o.id && el.contains(document.activeElement) && document.activeElement !== document.body) {
    return;
  }
  el.dataset.for = o.id;
  const vecRow = (label: string, key: 'position' | 'rotation' | 'scale', step: number) =>
    `<label class="vec"><span>${label}</span>${o[key]
      .map((v, i) => `<input type="number" step="${step}" data-key="${key}" data-i="${i}" value="${+v.toFixed(3)}">`)
      .join('')}</label>`;
  el.innerHTML = `
    <div class="insp-head"><strong>${o.name}</strong> <code>${o.id}</code></div>
    <div class="gizmo-modes">
      <button data-mode="translate">Move</button><button data-mode="rotate">Rotate</button><button data-mode="scale">Scale</button>
    </div>
    ${vecRow('Position (m)', 'position', 0.05)}
    ${vecRow('Rotation (°)', 'rotation', 5)}
    ${vecRow('Scale', 'scale', 0.05)}
    <label class="row"><span>Colour</span><input type="color" data-key="color" value="${o.color}"></label>
    <label class="row"><span>Material</span><select data-key="material">${MATERIALS.map(
      (m) => `<option ${m === o.material ? 'selected' : ''}>${m}</option>`,
    ).join('')}</select></label>
    <button class="danger" data-act="delete">Delete object</button>`;
  el.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => {
    b.classList.toggle('on', editor.gizmo.mode === b.dataset.mode);
    b.onclick = () => {
      editor.gizmo.setMode(b.dataset.mode as 'translate');
      renderInspector(el, scene, editor);
    };
  });
  el.querySelectorAll<HTMLInputElement>('input[type=number]').forEach((inp) => {
    inp.onchange = () => {
      const key = inp.dataset.key as 'position' | 'rotation' | 'scale';
      const v = [...o[key]] as Vec3;
      v[Number(inp.dataset.i)] = Number(inp.value);
      scene.updateObject(o.id, { [key]: v });
    };
  });
  (el.querySelector('input[type=color]') as HTMLInputElement).oninput = (e) =>
    scene.updateObject(o.id, { color: (e.target as HTMLInputElement).value });
  (el.querySelector('select') as HTMLSelectElement).onchange = (e) =>
    scene.updateObject(o.id, { material: (e.target as HTMLSelectElement).value as MaterialKind });
  (el.querySelector('[data-act=delete]') as HTMLButtonElement).onclick = () => editor.deleteSelected();
}
