// Build mode — process 1 (Recommendation-Assisted Proxy Mapping) and
// process 2 (Manual Proxy Placement and Adjustment) share this AR view.
import * as THREE from 'three';
import { state, commit, subscribe, resolveProxy, newUid } from './state.js';
import { cameraFeed, feedElement, onFeedChange, captureFrame, usePhoto } from './camera.js';
import { extractPlanes } from './tracking.js';
import { raycastPlanes, placeProxy, moveProxy, rotateProxy, scaleProxy, removeProxy } from './placement.js';
import { matchProxies } from './shared/affordances.js';
import { CATEGORIES } from './shared/library.js';
import { buildModel, thumbnail } from './models.js';
import { el, toast, api } from './ui.js';

const CATEGORY_LABEL = { scene: 'Scene', boundary: 'Boundaries', obstacle: 'Obstacles', interactable: 'Interactables', game_object: 'Game objects' };

export function initBuild(root, { onStartVR }) {
  // ---------- local UI state ----------
  let planes = [];                 // planes_1
  let objectClass = null;          // object_class_1 {object_class, confidence, alternatives}
  let recommendations = [];        // proxy_recommendations_1
  let pending = null;              // selected_proxy_1 / selected_proxy_2 awaiting a placement: {proxyId, mappedClass, source}
  let selectedUid = null;          // placed proxy being adjusted (process 2)
  let addingSurface = false;
  let recognizing = false;
  let autoTimer = null;
  let libraryFilter = 'all';
  let active = false;

  // ---------- DOM ----------
  const stage = el('div', { class: 'stage' });
  const canvas = el('canvas', { class: 'overlay' });
  const hint = el('div', { class: 'hint' });
  const noFeed = el('div', { class: 'nofeed' },
    el('p', {}, 'No camera available.'),
    el('label', { class: 'btn' }, 'Use a photo of the room…', el('input', { type: 'file', accept: 'image/*', hidden: true, onchange: (e) => e.target.files[0] && usePhoto(e.target.files[0]) })));
  stage.append(canvas, noFeed, hint);
  const stageWrap = el('div', { class: 'stage-wrap' }, stage);

  const recognizeBtn = el('button', { class: 'btn primary', onclick: () => recognize() }, 'Recognize object');
  const autoToggle = el('input', { type: 'checkbox', onchange: (e) => setAuto(e.target.checked) });
  const classOut = el('div', { class: 'class-out muted' }, 'Point the camera at a physical object and press Recognize.');
  const recoList = el('div', { class: 'cards' });

  const selPanel = el('div', { class: 'sel-panel' });
  const libFilters = el('div', { class: 'chips' });
  const libGrid = el('div', { class: 'cards small' });

  const poseInputs = {};
  const poseSliders = el('div', { class: 'sliders' },
    slider('height', 'Camera height (m)', 0.3, 2.2, 0.01),
    slider('pitch', 'Camera tilt (°)', -85, 10, 1, (v) => (v * Math.PI) / 180, (v) => (v * 180) / Math.PI),
    slider('fovY', 'Vertical field of view (°)', 35, 100, 1),
    slider('yaw', 'Heading (°)', -180, 180, 1, (v) => (v * Math.PI) / 180, (v) => (v * 180) / Math.PI));
  const surfHeight = el('input', { type: 'number', value: '0.75', step: '0.05', min: '0.1', max: '2.5', class: 'num' });
  const surfBtn = el('button', { class: 'btn', onclick: () => { addingSurface = !addingSurface; pending = null; refreshHint(); surfBtn.classList.toggle('on', addingSurface); } }, 'Add surface');
  const surfList = el('ul', { class: 'surf-list' });
  const sceneSummary = el('div', { class: 'muted' });

  const panel = el('aside', { class: 'panel' },
    el('section', {},
      el('h3', {}, '1 · Recognize & recommend'),
      el('div', { class: 'row' }, recognizeBtn, el('label', { class: 'check' }, autoToggle, ' auto-scan every 6 s')),
      classOut, recoList),
    el('section', {}, el('h3', {}, 'Selected proxy'), selPanel),
    el('section', {},
      el('h3', {}, '2 · Proxy library'),
      el('p', { class: 'muted' }, 'Drag a proxy onto a detected surface, or click it and tap the view.'),
      libFilters, libGrid),
    el('details', {},
      el('summary', {}, 'Tracking & surfaces'),
      el('p', { class: 'muted' }, 'Align the floor grid with the real floor. Move the viewpoint with W A S D, turn with Q / E.'),
      poseSliders,
      el('div', { class: 'row' }, el('span', {}, 'Surface height (m)'), surfHeight, surfBtn),
      surfList),
    el('section', { class: 'footer' },
      sceneSummary,
      el('div', { class: 'row' },
        el('button', { class: 'btn danger', onclick: () => { if (confirm('Remove all placed proxies?')) { state.virtual_scene.proxies = []; selectedUid = null; commit('clear'); } } }, 'Clear scene'),
        el('button', { class: 'btn primary', onclick: () => onStartVR() }, 'Finish → Start VR'))));

  root.append(stageWrap, panel);

  function slider(key, label, min, max, step, toState = (v) => v, fromState = (v) => v) {
    const out = el('span', { class: 'val' });
    const input = el('input', { type: 'range', min, max, step,
      oninput: (e) => { state.pose[key] = toState(Number(e.target.value)); out.textContent = Number(e.target.value).toFixed(step < 1 ? 2 : 0); commit('pose'); } });
    poseInputs[key] = () => { const v = fromState(state.pose[key]); input.value = v; out.textContent = Number(v).toFixed(step < 1 ? 2 : 0); };
    return el('label', { class: 'slider' }, el('span', {}, label), input, out);
  }

  // ---------- Three.js overlay ----------
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  const scene3 = new THREE.Scene();
  scene3.add(new THREE.HemisphereLight('#ffffff', '#445', 1.4));
  const sun = new THREE.DirectionalLight('#ffffff', 1.5);
  sun.position.set(3, 6, 2);
  scene3.add(sun);
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.05, 100);
  camera.rotation.order = 'YXZ';
  const planesGroup = new THREE.Group();
  const proxiesGroup = new THREE.Group();
  scene3.add(planesGroup, proxiesGroup);
  let ghost = null;
  let ghostId = null;
  let selectionBox = null;

  function fitStage() {
    const wrap = stageWrap.getBoundingClientRect();
    const aspect = cameraFeed.aspect;
    let w = wrap.width, h = w / aspect;
    if (h > wrap.height) { h = wrap.height; w = h * aspect; }
    stage.style.width = `${w}px`;
    stage.style.height = `${h}px`;
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    state.pose.aspect = aspect;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
  }

  function attachFeed() {
    stage.querySelectorAll('.feed').forEach((n) => n.remove());
    noFeed.hidden = cameraFeed.mode !== 'none';
    if (cameraFeed.mode !== 'none') {
      stage.prepend(feedElement());
      if (cameraFeed.mode === 'live') cameraFeed.video.play().catch(() => {});
    }
    fitStage();
  }
  onFeedChange(() => active && attachFeed());
  new ResizeObserver(() => active && fitStage()).observe(stageWrap);

  // tool_1 extract — recompute planes whenever the scene or surfaces change
  function syncPlanes() {
    planes = extractPlanes(state.virtual_scene, state.surfaces, resolveProxy);
    planesGroup.clear();
    for (const p of planes) {
      if (p.kind === 'floor') {
        const grid = new THREE.GridHelper(p.size.w, p.size.w * 2, '#5ee7ff', '#5ee7ff');
        grid.material.transparent = true;
        grid.material.opacity = 0.35;
        planesGroup.add(grid);
      } else {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(p.size.w, p.size.d),
          new THREE.MeshBasicMaterial({ color: '#5ee7ff', transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false }));
        mesh.rotation.set(-Math.PI / 2, p.rotationY || 0, 0, 'YXZ');
        mesh.position.set(p.center.x, p.height + 0.005, p.center.z);
        planesGroup.add(mesh);
      }
    }
    surfList.replaceChildren(...state.surfaces.map((s) => el('li', {}, `Surface at ${s.height.toFixed(2)} m `,
      el('button', { class: 'link', onclick: () => { state.surfaces = state.surfaces.filter((x) => x.id !== s.id); commit('surface'); } }, 'remove'))));
  }

  function syncProxies() {
    proxiesGroup.clear();
    for (const placed of state.virtual_scene.proxies) {
      const def = resolveProxy(placed.proxyId);
      if (!def) continue;
      const model = buildModel(def.parts, { opacity: 0.88, emissive: placed.uid === selectedUid ? '#3355ff' : undefined });
      model.position.set(placed.position.x, placed.position.y, placed.position.z);
      model.rotation.y = placed.rotationY || 0;
      model.scale.setScalar(placed.scale || 1);
      model.userData.uid = placed.uid;
      proxiesGroup.add(model);
    }
    if (selectionBox) scene3.remove(selectionBox);
    selectionBox = null;
    const sel = proxiesGroup.children.find((m) => m.userData.uid === selectedUid);
    if (sel) { selectionBox = new THREE.BoxHelper(sel, '#ffd400'); scene3.add(selectionBox); }
  }

  function setGhost(proxyId, hit) {
    if (ghostId !== proxyId) {
      if (ghost) scene3.remove(ghost);
      ghost = proxyId ? buildModel(resolveProxy(proxyId)?.parts, { opacity: 0.45 }) : null;
      ghostId = proxyId;
      if (ghost) scene3.add(ghost);
    }
    if (ghost) {
      ghost.visible = !!hit;
      if (hit) ghost.position.set(hit.x, hit.y, hit.z);
    }
  }

  // ---------- panels ----------
  function renderSelected() {
    const placed = state.virtual_scene.proxies.find((p) => p.uid === selectedUid);
    if (!placed) {
      selPanel.replaceChildren(el('p', { class: 'muted' }, 'Tap a placed proxy to move (drag), rotate (Shift+wheel / two-finger twist / R), resize (wheel / pinch / + −) or remove it (Delete).'));
      return;
    }
    const def = resolveProxy(placed.proxyId);
    const act = (fn) => () => { fn(); commit('adjust'); };
    selPanel.replaceChildren(
      el('div', { class: 'sel-head' }, el('img', { src: thumbnail(def.id, def.parts), class: 'thumb' }),
        el('div', {}, el('strong', {}, def.name), el('div', { class: 'muted' }, placed.mappedClass ? `mapped to physical ${placed.mappedClass}` : `${def.category} · manual`))),
      el('div', { class: 'row wrap' },
        el('button', { class: 'btn', onclick: act(() => rotateProxy(placed, -Math.PI / 12)) }, '⟲ 15°'),
        el('button', { class: 'btn', onclick: act(() => rotateProxy(placed, Math.PI / 12)) }, '⟳ 15°'),
        el('button', { class: 'btn', onclick: act(() => scaleProxy(placed, 1 / 1.1)) }, '−'),
        el('span', { class: 'val' }, `${Math.round((placed.scale || 1) * 100)}%`),
        el('button', { class: 'btn', onclick: act(() => scaleProxy(placed, 1.1)) }, '+'),
        el('button', { class: 'btn danger', onclick: act(() => { removeProxy(state.virtual_scene, placed.uid); selectedUid = null; }) }, 'Remove')));
  }

  function card(proxy, extra, onPick) {
    const c = el('div', { class: `card ${pending?.proxyId === proxy.id ? 'on' : ''}`, draggable: 'true', title: proxy.name, onclick: () => onPick() },
      el('img', { src: thumbnail(proxy.id, proxy.parts), draggable: 'false' }),
      el('div', { class: 'card-name' }, proxy.name),
      extra ? el('div', { class: 'card-extra' }, extra) : null);
    c.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/plain', proxy.id);
      e.dataTransfer.effectAllowed = 'copy';
      pending = { proxyId: proxy.id, mappedClass: extra ? objectClass?.object_class : null, source: extra ? 'recommendation' : 'library' };
      refreshHint();
    });
    return c;
  }

  function renderRecommendations() {
    if (!objectClass) return;
    // tool_2 match is re-run so recommendations always come from the active proxy_library
    recommendations = objectClass.object_class === 'none' ? [] : matchProxies(objectClass.object_class, state.proxy_library);
    if (objectClass.object_class === 'none') {
      classOut.replaceChildren(el('span', {}, 'No supported physical object recognized. Try a chair, table, sofa, door, box, cup…'));
      recoList.replaceChildren();
      return;
    }
    classOut.replaceChildren(
      el('span', { class: 'tag' }, objectClass.object_class.replace('_', ' ')),
      el('span', { class: 'muted' }, ` ${Math.round(objectClass.confidence * 100)}% confidence`),
      objectClass.alternatives.length ? el('div', { class: 'muted small' }, `also possible: ${objectClass.alternatives.join(', ')}`) : null);
    if (!recommendations.length) {
      recoList.replaceChildren(el('p', { class: 'muted' }, 'No proxy in the current library has matching affordances.'));
      return;
    }
    recoList.replaceChildren(...recommendations.map((r) => card(r.proxy, r.shared.join(' · '), () => {
      // human_1 select -> selected_proxy_1
      pending = { proxyId: r.proxy.id, mappedClass: objectClass.object_class, source: 'recommendation' };
      selectedUid = null; addingSurface = false;
      renderAll();
    })));
  }

  function renderLibrary() {
    const cats = ['all', ...CATEGORIES.filter((c) => state.proxy_library.some((p) => p.category === c))];
    libFilters.replaceChildren(...cats.map((c) => el('button', { class: `chip ${libraryFilter === c ? 'on' : ''}`, onclick: () => { libraryFilter = c; renderLibrary(); } }, c === 'all' ? 'All' : CATEGORY_LABEL[c])));
    const items = state.proxy_library.filter((p) => libraryFilter === 'all' || p.category === libraryFilter);
    libGrid.replaceChildren(...items.map((p) => card(p, null, () => {
      // human_1 select -> selected_proxy_2
      pending = pending?.proxyId === p.id && pending.source === 'library' ? null : { proxyId: p.id, mappedClass: null, source: 'library' };
      selectedUid = null; addingSurface = false;
      renderAll();
    })));
  }

  function refreshHint() {
    let text = '';
    if (pending) text = `Tap where the ${pending.mappedClass ? `physical ${pending.mappedClass.replace('_', ' ')}` : 'proxy'} should go to place the ${resolveProxy(pending.proxyId)?.name}. Esc to cancel.`;
    else if (addingSurface) text = `Tap the floor under a physical surface to add a ${Number(surfHeight.value).toFixed(2)} m high surface.`;
    else if (recognizing) text = 'Recognizing…';
    hint.textContent = text;
    hint.hidden = !text;
    if (!pending) setGhost(null);
  }

  function renderSummary() {
    const n = state.virtual_scene.proxies.length;
    const mapped = state.virtual_scene.proxies.filter((p) => p.mappedClass).length;
    const env = state.virtual_scene.environment;
    sceneSummary.textContent = `${n} proxies placed (${mapped} mapped to recognized objects) · ${planes.length} surfaces · theme: ${env ? env.name : 'Adventure (default)'}`;
  }

  function renderAll() {
    syncPlanes(); syncProxies(); renderSelected(); renderRecommendations(); renderLibrary(); refreshHint(); renderSummary();
    Object.values(poseInputs).forEach((f) => f());
  }
  subscribe((reason) => { if (reason !== 'pose') renderAll(); });

  // ---------- model_1 assign + tool_2 match ----------
  async function recognize() {
    if (recognizing) return;
    const image = captureFrame();
    if (!image) { toast('No camera frame to classify. Allow the camera or load a photo.'); return; }
    recognizing = true;
    recognizeBtn.disabled = true;
    recognizeBtn.textContent = 'Recognizing…';
    refreshHint();
    try {
      objectClass = await api('/api/classify', { image });          // model_1 assign -> object_class_1
      renderRecommendations();                                       // tool_2 match -> proxy_recommendations_1
    } catch (e) {
      toast(`Recognition failed: ${e.message}`);
    } finally {
      recognizing = false;
      recognizeBtn.disabled = false;
      recognizeBtn.textContent = 'Recognize object';
      refreshHint();
    }
  }
  function setAuto(on) {
    clearInterval(autoTimer);
    autoTimer = on ? setInterval(() => { if (active && !pending && !document.hidden) recognize(); }, 6000) : null;
    if (on) recognize();
  }

  // ---------- tool_3: pointer, touch, wheel, drag-and-drop ----------
  const pointers = new Map();
  let drag = null;     // {uid}
  let gesture = null;  // {dist, angle, scale, rot}
  const raycaster = new THREE.Raycaster();

  function uv(e) {
    const r = canvas.getBoundingClientRect();
    return { u: (e.clientX - r.left) / r.width, v: (e.clientY - r.top) / r.height };
  }
  function pickProxy(e) {
    const { u, v } = uv(e);
    raycaster.setFromCamera(new THREE.Vector2(u * 2 - 1, 1 - v * 2), camera);
    const hit = raycaster.intersectObjects(proxiesGroup.children, true)[0];
    let o = hit?.object;
    while (o && !o.userData.uid) o = o.parent;
    return o?.userData.uid || null;
  }
  function doPlace(hit) {
    // tool_3 modify: (selected_proxy + placement) -> virtual_scene'
    const placed = placeProxy(state.virtual_scene, { uid: newUid(), proxyId: pending.proxyId, hit, mappedClass: pending.mappedClass, rotationY: state.pose.yaw });
    toast(`Placed ${resolveProxy(placed.proxyId).name}${placed.mappedClass ? ` over the ${placed.mappedClass}` : ''}.`);
    pending = null;
    selectedUid = placed.uid;
    commit('place');
  }

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e);
    if (pointers.size === 2 && selectedUid) {
      const [a, b] = [...pointers.values()];
      const placed = state.virtual_scene.proxies.find((p) => p.uid === selectedUid);
      gesture = { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), angle: Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX), scale: placed.scale || 1, rot: placed.rotationY || 0 };
      drag = null;
      return;
    }
    if (pending || addingSurface) return;
    const uid = pickProxy(e);
    if (uid) { selectedUid = uid; drag = { uid, moved: false }; renderAll(); }
    else if (selectedUid) { selectedUid = null; renderAll(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, e);
    const { u, v } = uv(e);
    if (gesture && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const placed = state.virtual_scene.proxies.find((p) => p.uid === selectedUid);
      if (!placed) return;
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      const angle = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX);
      placed.scale = Math.max(0.2, Math.min(5, gesture.scale * (dist / gesture.dist)));
      placed.rotationY = gesture.rot - (angle - gesture.angle);
      syncProxies();
      return;
    }
    if (pending) { setGhost(pending.proxyId, raycastPlanes(u, v, planes, state.pose)); return; }
    if (drag) {
      const hit = raycastPlanes(u, v, planes, state.pose, { excludeSourceUid: drag.uid });
      const placed = state.virtual_scene.proxies.find((p) => p.uid === drag.uid);
      if (hit && placed) { moveProxy(placed, hit); drag.moved = true; syncProxies(); }
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    const { u, v } = uv(e);
    if (gesture) { if (pointers.size < 2) { gesture = null; commit('gesture'); } return; }
    if (pending) {
      const hit = raycastPlanes(u, v, planes, state.pose);
      if (hit) doPlace(hit); else toast('No detected surface there.');
      return;
    }
    if (addingSurface) {
      const hit = raycastPlanes(u, v, planes.filter((p) => p.kind === 'floor'), state.pose);
      if (!hit) { toast('Tap on the floor grid.'); return; }
      state.surfaces.push({ id: `surf-${Date.now()}`, height: Number(surfHeight.value) || 0.75, center: { x: hit.x, z: hit.z }, size: { w: 0.9, d: 0.6 }, rotationY: state.pose.yaw });
      addingSurface = false;
      surfBtn.classList.remove('on');
      commit('surface');
      return;
    }
    if (drag) { const moved = drag.moved; drag = null; if (moved) commit('move'); }
  };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); gesture = null; drag = null; });
  canvas.addEventListener('wheel', (e) => {
    const placed = state.virtual_scene.proxies.find((p) => p.uid === selectedUid);
    if (!placed) return;
    e.preventDefault();
    if (e.shiftKey) rotateProxy(placed, Math.sign(e.deltaY) * (Math.PI / 24));
    else scaleProxy(placed, e.deltaY < 0 ? 1.05 : 1 / 1.05);
    commit('adjust');
  }, { passive: false });

  stage.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (!pending) return;
    const { u, v } = uv(e);
    setGhost(pending.proxyId, raycastPlanes(u, v, planes, state.pose));
  });
  stage.addEventListener('dragleave', () => setGhost(pending?.proxyId, null));
  stage.addEventListener('drop', (e) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    if (!id) return;
    if (!pending || pending.proxyId !== id) pending = { proxyId: id, mappedClass: null, source: 'library' };
    const { u, v } = uv(e);
    const hit = raycastPlanes(u, v, planes, state.pose);
    if (hit) doPlace(hit); else { toast('Drop onto a detected surface.'); pending = null; refreshHint(); }
  });

  window.addEventListener('keydown', (e) => {
    if (!active || e.target.matches('input, textarea')) return;
    const placed = state.virtual_scene.proxies.find((p) => p.uid === selectedUid);
    const k = e.key.toLowerCase();
    const step = 0.25;
    const fx = -Math.sin(state.pose.yaw), fz = -Math.cos(state.pose.yaw);
    if (k === 'escape') { pending = null; addingSurface = false; surfBtn.classList.remove('on'); renderAll(); }
    else if ((k === 'delete' || k === 'backspace') && placed) { removeProxy(state.virtual_scene, placed.uid); selectedUid = null; commit('remove'); }
    else if (k === 'r' && placed) { rotateProxy(placed, (e.shiftKey ? -1 : 1) * Math.PI / 12); commit('adjust'); }
    else if ((k === '+' || k === '=') && placed) { scaleProxy(placed, 1.1); commit('adjust'); }
    else if (k === '-' && placed) { scaleProxy(placed, 1 / 1.1); commit('adjust'); }
    else if (k === 'w') { state.pose.x += fx * step; state.pose.z += fz * step; commit('pose'); }
    else if (k === 's') { state.pose.x -= fx * step; state.pose.z -= fz * step; commit('pose'); }
    else if (k === 'a') { state.pose.x += fz * step; state.pose.z -= fx * step; commit('pose'); }
    else if (k === 'd') { state.pose.x -= fz * step; state.pose.z += fx * step; commit('pose'); }
    else if (k === 'q') { state.pose.yaw += Math.PI / 24; commit('pose'); poseInputs.yaw(); }
    else if (k === 'e') { state.pose.yaw -= Math.PI / 24; commit('pose'); poseInputs.yaw(); }
  });

  // ---------- render loop ----------
  function frame() {
    if (active) {
      const p = state.pose;
      camera.position.set(p.x, p.height, p.z);
      camera.rotation.set(p.pitch, p.yaw, 0);
      if (camera.fov !== p.fovY) { camera.fov = p.fovY; camera.updateProjectionMatrix(); }
      if (selectionBox) selectionBox.update();
      renderer.render(scene3, camera);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  return {
    show() { active = true; attachFeed(); renderAll(); },
    hide() { active = false; },
  };
}
