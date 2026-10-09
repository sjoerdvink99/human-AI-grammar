// Immersive mode (WebXR). Controller rays interact with in-world canvas panels:
//  - voice + suggestion_widgets panel (processes 2, 4, 5, 6)
//  - object library panel (process 8)
//  - selected-object panel (process 7); trigger on an object selects it, grip grabs and moves it.
import * as THREE from 'three';
import { VRButton } from 'three/examples/jsm/webxr/VRButton.js';
import { MATERIALS } from '../shared/types';
import { addFromLibrary, regenerate, toggleRecording, toggleSuggestion } from './flows';
import { categories, previewsFor } from './library';
import type { SceneManager } from './scene';
import { emit, latestActions, store, subscribe } from './store';

type Hit = { x: number; y: number; w: number; h: number; fn: () => void };
const PX_PER_M = 640;

class Panel {
  readonly canvas = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  readonly mesh: THREE.Mesh;
  hits: Hit[] = [];
  constructor(wm: number, hm: number) {
    this.canvas.width = Math.round(wm * PX_PER_M);
    this.canvas.height = Math.round(hm * PX_PER_M);
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(wm, hm), new THREE.MeshBasicMaterial({ map: this.texture, transparent: true }));
    this.mesh.userData.panel = this;
  }
  begin(title: string) {
    const c = this.ctx;
    this.hits = [];
    c.clearRect(0, 0, this.canvas.width, this.canvas.height);
    c.fillStyle = 'rgba(22,26,34,0.92)';
    roundRect(c, 0, 0, this.canvas.width, this.canvas.height, 24);
    c.fill();
    this.text(title, 24, 44, 30, '#9ecbff', true);
  }
  text(s: string, x: number, y: number, size = 22, color = '#e8eef7', bold = false) {
    this.ctx.font = `${bold ? 'bold ' : ''}${size}px system-ui, sans-serif`;
    this.ctx.fillStyle = color;
    this.ctx.fillText(s, x, y);
  }
  wrap(s: string, x: number, y: number, maxW: number, size = 20, maxLines = 3, color = '#c9d3e0') {
    this.ctx.font = `${size}px system-ui, sans-serif`;
    const words = s.split(/\s+/);
    let line = '';
    let lines = 0;
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (this.ctx.measureText(t).width > maxW && line) {
        if (++lines >= maxLines) return this.text(`${line}…`, x, y, size, color), y + size * 1.3;
        this.text(line, x, y, size, color);
        y += size * 1.3;
        line = w;
      } else line = t;
    }
    if (line) this.text(line, x, y, size, color);
    return y + size * 1.3;
  }
  button(label: string, x: number, y: number, w: number, h: number, fn: () => void, opts: { on?: boolean; disabled?: boolean } = {}) {
    const c = this.ctx;
    c.fillStyle = opts.disabled ? '#3a404a' : opts.on ? '#2e7dd7' : '#4a5566';
    roundRect(c, x, y, w, h, 10);
    c.fill();
    c.font = `${Math.round(h * 0.42)}px system-ui, sans-serif`;
    c.fillStyle = opts.disabled ? '#8892a0' : '#fff';
    c.textAlign = 'center';
    c.fillText(label, x + w / 2, y + h * 0.65, w - 8);
    c.textAlign = 'left';
    if (!opts.disabled) this.hits.push({ x, y, w, h, fn });
  }
  end() {
    this.texture.needsUpdate = true;
  }
  click(uv: THREE.Vector2) {
    const x = uv.x * this.canvas.width;
    const y = (1 - uv.y) * this.canvas.height;
    this.hits.find((h) => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h)?.fn();
  }
}

function roundRect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
}

const imgCache = new Map<string, HTMLImageElement>();
function img(src: string, onload: () => void) {
  let i = imgCache.get(src);
  if (!i) {
    i = new Image();
    i.onload = onload;
    i.src = src;
    imgCache.set(src, i);
  }
  return i.complete ? i : null;
}

export function setupVR(renderer: THREE.WebGLRenderer, scene: SceneManager, camera: THREE.PerspectiveCamera, buttonHost: HTMLElement) {
  renderer.xr.enabled = true;
  const btn = VRButton.createButton(renderer);
  btn.style.position = 'static';
  buttonHost.append(btn);

  // Rig so the user starts at the front of the room looking towards the back wall.
  const rig = new THREE.Group();
  scene.three.add(rig);
  const hud = new THREE.Group();
  scene.three.add(hud);
  hud.visible = false;

  const main = new Panel(1.1, 1.0);
  const lib = new Panel(0.8, 0.75);
  const obj = new Panel(0.6, 0.45);
  main.mesh.position.set(0, 0, 0);
  lib.mesh.position.set(-0.98, 0.05, 0.3);
  lib.mesh.rotation.y = Math.PI / 5;
  obj.mesh.position.set(0.88, -0.1, 0.25);
  obj.mesh.rotation.y = -Math.PI / 5;
  hud.add(main.mesh, lib.mesh, obj.mesh);
  const panels = [main, lib, obj];

  let roundIdx = 0;
  let libPage = 0;

  function drawMain() {
    main.begin('Design request');
    const v = store.voice.state;
    main.button(v === 'recording' ? '■ Stop' : v === 'transcribing' ? '… transcribing' : '🎤 Speak', 24, 64, 200, 56, () => toggleRecording(), {
      on: v === 'recording',
      disabled: v === 'transcribing',
    });
    main.wrap(store.voice.error ? `⚠ ${store.voice.error}` : store.request ? `“${store.request}”` : 'Press Speak, say your request, press Stop.', 240, 98, 440, 20, 2);
    const rounds = store.rounds;
    roundIdx = Math.min(roundIdx, Math.max(0, rounds.length - 1));
    const r = rounds[roundIdx];
    let y = 150;
    if (rounds.length > 1) {
      main.button('◀ older', 470, 136, 110, 40, () => ((roundIdx = Math.min(rounds.length - 1, roundIdx + 1)), redraw()), { disabled: roundIdx >= rounds.length - 1 });
      main.button('newer ▶', 590, 136, 110, 40, () => ((roundIdx = Math.max(0, roundIdx - 1)), redraw()), { disabled: roundIdx === 0 });
    }
    if (!r) return main.end();
    main.text(`Request ${r.id}: “${r.request.slice(0, 40)}${r.request.length > 40 ? '…' : ''}”`, 24, y + 14, 20, '#9ecbff');
    y += 34;
    if (r.status === 'generating') main.text('generating suggestions…', 24, y + 24, 22);
    if (r.status === 'error') main.wrap(`⚠ ${r.error}`, 24, y + 24, 640, 20);
    r.items.slice(0, 4).forEach((it, i) => {
      const top = y + i * 116;
      main.ctx.fillStyle = it.applied ? 'rgba(46,125,215,0.25)' : 'rgba(255,255,255,0.06)';
      roundRect(main.ctx, 16, top, main.canvas.width - 32, 106, 12);
      main.ctx.fill();
      main.text(`${i + 1}. ${it.suggestion.title}`, 30, top + 30, 22, '#fff', true);
      main.wrap(it.suggestion.description, 30, top + 56, 440, 17, 2);
      const busy = it.status !== 'ready';
      const label = it.status === 'translating' ? 'preparing…' : it.status === 'regenerating' ? 'regenerating…' : it.status === 'error' ? 'failed' : it.applied ? 'Undo' : 'Apply';
      main.button(label, 486, top + 14, 100, 78, () => toggleSuggestion(it), { on: !!it.applied, disabled: busy || !latestActions(it) });
      main.button('↻ Regen', 594, top + 14, 90, 78, () => regenerate(it), { disabled: busy });
    });
    main.end();
  }

  function drawLib() {
    lib.begin('Object library');
    const cats = categories();
    if (!store.category || !cats.includes(store.category)) store.category = cats[0];
    cats.forEach((c, i) =>
      lib.button(c, 16 + (i % 4) * 124, 64 + Math.floor(i / 4) * 46, 116, 38, () => ((store.category = c), (libPage = 0), emit()), { on: c === store.category }),
    );
    const top = 64 + Math.ceil(cats.length / 4) * 46 + 8;
    const items = previewsFor(store.category!);
    const per = 8;
    const pages = Math.max(1, Math.ceil(items.length / per));
    libPage = Math.min(libPage, pages - 1);
    items.slice(libPage * per, libPage * per + per).forEach((p, i) => {
      const x = 16 + (i % 4) * 124;
      const y = top + Math.floor(i / 4) * 150;
      const im = img(p.thumbnail, redraw);
      if (im) lib.ctx.drawImage(im, x, y, 116, 116);
      lib.text(p.name.slice(0, 14), x, y + 136, 16);
      lib.hits.push({ x, y, w: 116, h: 140, fn: () => placeInFront(p.assetId) });
    });
    if (pages > 1) {
      lib.button('◀', 16, lib.canvas.height - 56, 80, 44, () => ((libPage = Math.max(0, libPage - 1)), redraw()));
      lib.button('▶', 104, lib.canvas.height - 56, 80, 44, () => ((libPage = Math.min(pages - 1, libPage + 1)), redraw()));
    }
    lib.end();
  }

  function drawObj() {
    obj.begin('Selected object');
    const o = store.selectedObjectId ? scene.get(store.selectedObjectId) : undefined;
    if (!o) {
      obj.wrap('Point at an object and pull the trigger to select it. Hold grip to grab and move it.', 24, 90, 330, 20, 4);
      return obj.end();
    }
    obj.text(`${o.name} (${o.id})`, 24, 84, 20, '#fff', true);
    const B = (l: string, x: number, y: number, fn: () => void) => obj.button(l, x, y, 112, 50, fn);
    B('⟲ 15°', 24, 104, () => scene.updateObject(o.id, { rotation: [o.rotation[0], o.rotation[1] + 15, o.rotation[2]] }));
    B('⟳ 15°', 144, 104, () => scene.updateObject(o.id, { rotation: [o.rotation[0], o.rotation[1] - 15, o.rotation[2]] }));
    B('Bigger', 264, 104, () => scene.updateObject(o.id, { scale: o.scale.map((s) => +(s * 1.1).toFixed(3)) as [number, number, number] }));
    B('Smaller', 24, 164, () => scene.updateObject(o.id, { scale: o.scale.map((s) => +(s / 1.1).toFixed(3)) as [number, number, number] }));
    B('Colour', 144, 164, () => scene.updateObject(o.id, { color: PALETTE[(PALETTE.indexOf(o.color) + 1) % PALETTE.length] }));
    B(o.material, 264, 164, () => scene.updateObject(o.id, { material: MATERIALS[(MATERIALS.indexOf(o.material) + 1) % MATERIALS.length] }));
    obj.button('Delete', 24, 224, 352, 46, () => {
      store.selectedObjectId = null;
      scene.removeObject(o.id);
      emit();
    });
    obj.end();
  }

  function redraw() {
    if (!renderer.xr.isPresenting) return;
    drawMain();
    drawLib();
    drawObj();
  }
  subscribe(redraw);
  scene.onChange(redraw);

  function recenterHud() {
    const head = renderer.xr.getCamera();
    const p = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
    dir.y = 0;
    dir.normalize();
    hud.position.copy(p).addScaledVector(dir, 1.3);
    hud.position.y = p.y - 0.25;
    hud.lookAt(p.x, hud.position.y, p.z);
  }

  function placeInFront(assetId: string) {
    const head = renderer.xr.getCamera();
    const p = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion()));
    dir.y = 0;
    dir.normalize();
    const { width, depth } = scene.state.room;
    const x = THREE.MathUtils.clamp(p.x + dir.x * 1.5, -width / 2 + 0.3, width / 2 - 0.3);
    const z = THREE.MathUtils.clamp(p.z + dir.z * 1.5, -depth / 2 + 0.3, depth / 2 - 0.3);
    addFromLibrary(assetId, [+x.toFixed(2), 0, +z.toFixed(2)]);
  }

  renderer.xr.addEventListener('sessionstart', () => {
    rig.position.set(0, 0, scene.state.room.depth / 2 - 0.6);
    rig.add(camera);
    hud.visible = true;
    setTimeout(() => {
      recenterHud();
      redraw();
    }, 300);
  });
  renderer.xr.addEventListener('sessionend', () => {
    hud.visible = false;
    scene.three.add(camera);
  });

  // ---- controllers
  const ray = new THREE.Raycaster();
  const tmp = new THREE.Matrix4();
  const grabbed = new Map<THREE.Object3D, THREE.Object3D>();
  for (let i = 0; i < 2; i++) {
    const ctrl = renderer.xr.getController(i);
    rig.add(ctrl);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]),
      new THREE.LineBasicMaterial({ color: '#7fc4ff' }),
    );
    line.scale.z = 5;
    ctrl.add(line);
    const castFrom = () => {
      tmp.identity().extractRotation(ctrl.matrixWorld);
      ray.ray.origin.setFromMatrixPosition(ctrl.matrixWorld);
      ray.ray.direction.set(0, 0, -1).applyMatrix4(tmp);
    };
    ctrl.addEventListener('selectstart', () => {
      castFrom();
      const ph = ray.intersectObjects(panels.map((p) => p.mesh), false)[0];
      if (ph?.uv && hud.visible) return (ph.object.userData.panel as Panel).click(ph.uv);
      const oh = ray.intersectObject(scene.root, true).find((h) => h.object.userData.objectId);
      store.selectedObjectId = oh ? oh.object.userData.objectId : null;
      emit();
    });
    ctrl.addEventListener('squeezestart', () => {
      castFrom();
      const oh = ray.intersectObject(scene.root, true).find((h) => h.object.userData.objectId);
      if (!oh) return;
      const id = oh.object.userData.objectId as string;
      const mesh = scene.meshOf(id)!;
      store.selectedObjectId = id;
      ctrl.attach(mesh);
      grabbed.set(ctrl, mesh);
      emit();
    });
    ctrl.addEventListener('squeezeend', () => {
      const mesh = grabbed.get(ctrl);
      if (!mesh) return;
      grabbed.delete(ctrl);
      scene.root.attach(mesh);
      // keep furniture upright: only yaw survives a grab
      const e = new THREE.Euler().setFromQuaternion(mesh.quaternion, 'YXZ');
      mesh.rotation.set(0, e.y, 0);
      scene.commitTransform(mesh.userData.objectId);
    });
  }

  // B / Y button recentres the panels in front of the user.
  let lastPressed = false;
  return function vrFrame() {
    if (!renderer.xr.isPresenting) return;
    const session = renderer.xr.getSession();
    let pressed = false;
    session?.inputSources.forEach((s) => (pressed ||= !!s.gamepad?.buttons[5]?.pressed));
    if (pressed && !lastPressed) recenterHud();
    lastPressed = pressed;
  };
}

const PALETTE = ['#f2f2f2', '#2b2b2b', '#8a5a35', '#c0392b', '#2e7dd7', '#3f8f3a', '#f9a825', '#7a8b6f', '#b39ddb', '#607d8b'];
