// Play mode — process 3 (Experience the Virtual Environment).
//  tool_4 translate : virtual_scene + camera_feed -> player_view + game_state
//  human_2 interact : walk / look / interact -> player_action
//  model_2 extract  : camera_feed -> object_boxes   (POST /api/detect)
//  tool_1 translate : object_boxes -> object_poses  (boxesToPoses)
//  tool_4 execute   : game_state + player_action + object_poses -> game_state'
import * as THREE from 'three';
import { state, resolveProxy } from './state.js';
import { cameraFeed, feedElement, captureFrame } from './camera.js';
import { boxesToPoses, dist2D } from './shared/geometry.js';
import { createGameState, stepGame, findInteractionTarget, COLLECT_RANGE, AFFORDANCE_VERBS_FOR } from './shared/game.js';
import { MODELS } from './shared/library.js';
import { buildModel } from './models.js';
import { el, toast, api } from './ui.js';

const DETECT_EVERY_MS = 8000;
const WALK_SPEED = 1.2;      // m/s
const TURN_SPEED = 1.6;      // rad/s
const IPD = 0.064;

export function initPlay(root, { onExit }) {
  let active = false;
  let playScene = null;      // virtual_scene with game anchors applied
  let game = null;           // game_state_1
  const player = { x: 0, z: 0, yaw: 0, pitch: 0, height: 1.4 };
  let stereo = false;
  let detecting = false;
  let queuedAction = null;
  let lastDetect = 0;
  let lastBoxes = [];
  let detectStatus = 'idle';
  const keys = new Set();

  // ---------- DOM ----------
  const canvas = el('canvas', { class: 'vr' });
  const tasksEl = el('ul', { class: 'tasks' });
  const statsEl = el('div', { class: 'stats' });
  const logEl = el('div', { class: 'log' });
  const promptEl = el('div', { class: 'prompt' });
  const pipBoxes = el('canvas', { class: 'pip-boxes' });
  const pipStatus = el('div', { class: 'pip-status' });
  const pip = el('div', { class: 'pip' }, pipBoxes, pipStatus);
  const finishEl = el('div', { class: 'finish', hidden: true });
  const stereoBtn = el('button', { class: 'btn', onclick: () => { stereo = !stereo; stereoBtn.classList.toggle('on', stereo); resize(); } }, 'Stereo (headset)');
  const interactBtn = el('button', { class: 'btn primary big', onclick: () => interact() }, 'Interact (E)');
  const pad = el('div', { class: 'pad' },
    ...[['↑', 'w'], ['←', 'q'], ['↓', 's'], ['→', 'e2']].map(([label, k]) =>
      el('button', { class: `btn pad-${k}`, onpointerdown: () => keys.add(k === 'e2' ? 'arrowright' : k === 'q' ? 'arrowleft' : k), onpointerup: () => keys.clear(), onpointerleave: () => keys.clear() }, label)));

  const hud = el('div', { class: 'hud' },
    el('div', { class: 'hud-tl panel-glass' }, el('h4', {}, 'Tasks'), tasksEl, statsEl),
    el('div', { class: 'hud-tr' }, stereoBtn, el('button', { class: 'btn', onclick: () => onExit() }, 'Exit VR')),
    el('div', { class: 'hud-bl panel-glass' }, logEl),
    promptEl,
    el('div', { class: 'hud-br' }, pad, interactBtn),
    el('div', { class: 'hud-pip panel-glass' }, el('div', { class: 'muted small' }, 'Operator view · camera feed & detections'), pip));
  root.append(canvas, hud, finishEl);

  // ---------- Three.js world ----------
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  const world = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  camera.rotation.order = 'YXZ';
  const proxyMeshes = new Map();
  const collectibleMeshes = new Map();
  const markers = new THREE.Group();

  function resize() {
    const w = root.clientWidth, h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = (stereo ? w / 2 : w) / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(() => active && resize()).observe(root);

  // tool_4 translate
  function buildWorld() {
    world.clear();
    proxyMeshes.clear();
    collectibleMeshes.clear();
    const env = playScene.environment;
    const palette = env?.palette || { sky: '#a9c6e8', ground: '#6b7a5a', fog: '#c9d6e6' };
    world.background = new THREE.Color(palette.sky);
    world.fog = new THREE.Fog(palette.fog, 8, 40);
    world.add(new THREE.HemisphereLight('#ffffff', palette.ground, 1.3));
    const sun = new THREE.DirectionalLight('#fff6e0', 1.6);
    sun.position.set(4, 8, 3);
    sun.castShadow = true;
    world.add(sun);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshStandardMaterial({ color: palette.ground, roughness: 1 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    world.add(ground);
    for (const e of env?.sceneElements || []) {
      const m = buildModel(env.sceneModels?.[e.assetId] || MODELS[e.assetId]);
      m.position.set(e.position.x, e.position.y, e.position.z);
      m.rotation.y = e.rotationY;
      m.scale.setScalar(e.scale);
      world.add(m);
    }
    if (!env) {
      // default Adventure surroundings
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        const m = buildModel(MODELS[i % 3 ? 'tree' : 'rock']);
        m.position.set(Math.cos(a) * (10 + (i % 4)), 0, Math.sin(a) * (10 + (i % 4)));
        m.scale.setScalar(1.2 + (i % 3) * 0.3);
        world.add(m);
      }
    }
    for (const placed of playScene.proxies) {
      const def = resolveProxy(placed.proxyId);
      if (!def || def.category === 'game_object') continue;
      const m = buildModel(def.parts);
      m.position.set(placed.position.x, placed.position.y, placed.position.z);
      m.rotation.y = placed.rotationY || 0;
      m.scale.setScalar(placed.scale || 1);
      proxyMeshes.set(placed.uid, m);
      world.add(m);
    }
    for (const c of game.collectibles) {
      const m = buildModel(MODELS[c.kind] || resolveProxy(c.kind)?.parts || MODELS.gem, { emissive: '#ffcc33' });
      m.position.set(c.position.x, c.position.y, c.position.z);
      collectibleMeshes.set(c.id, m);
      world.add(m);
    }
    world.add(markers);
  }

  function applyGameState() {
    for (const c of game.collectibles) {
      const m = collectibleMeshes.get(c.id);
      if (m) m.visible = !c.hidden && !c.collected;
    }
    for (const [uid, pos] of Object.entries(game.anchors)) {
      const placed = playScene.proxies.find((p) => p.uid === uid);
      if (placed) placed.position = { ...pos };
      proxyMeshes.get(uid)?.position.set(pos.x, pos.y, pos.z);
    }
    tasksEl.replaceChildren(...(game.tasks.length ? game.tasks.map((t) => el('li', { class: t.done ? 'done' : '' }, t.done ? '✔ ' : '○ ', t.label, t.verified ? el('span', { class: 'badge' }, 'haptic ✓') : null)) : [el('li', { class: 'muted' }, 'No interactable proxies were placed.')]));
    renderStats();
    logEl.replaceChildren(...game.log.slice(-6).map((l) => el('div', {}, l)));
    if (game.finished) {
      const secs = Math.round(((game.finishedAt || Date.now()) - game.startedAt) / 1000);
      finishEl.hidden = false;
      finishEl.replaceChildren(el('div', { class: 'finish-card' },
        el('h2', {}, 'Experience complete!'),
        el('p', {}, `Score ${game.score} · ${game.collected}/${game.totalCollectibles} items · ${secs} s`),
        el('div', { class: 'row' }, el('button', { class: 'btn', onclick: () => enter() }, 'Play again'), el('button', { class: 'btn primary', onclick: () => onExit() }, 'Back to Build'))));
    }
  }
  function renderStats() {
    const secs = Math.round((Date.now() - game.startedAt) / 1000);
    statsEl.textContent = `Items ${game.collected}/${game.totalCollectibles} · Score ${game.score} · ${secs}s`;
  }

  function execute(action, poses) {
    // tool_4 execute
    const { state: next, events } = stepGame(game, action, poses, playScene, resolveProxy);
    game = next;
    events.forEach((ev) => /complete|appeared|Collected/.test(ev) && toast(ev));
    applyGameState();
  }

  function playerAction(action, targetUid) {
    return { action, targetUid, position: { x: player.x, z: player.z }, heading: player.yaw };
  }

  // model_2 extract -> tool_1 translate -> tool_4 execute
  async function detectAndExecute(action) {
    if (detecting) { if (action.action === 'interact') queuedAction = action; return; }
    detecting = true;
    lastDetect = Date.now();
    const devicePose = { x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch, height: player.height, fovY: state.pose.fovY, aspect: cameraFeed.aspect };
    const image = captureFrame(640);
    let poses = [];
    if (image) {
      detectStatus = 'detecting…';
      renderPip();
      try {
        const { boxes } = await api('/api/detect', { image });     // object_boxes_1
        lastBoxes = boxes;
        poses = boxesToPoses(boxes, devicePose);                   // object_poses_1
        detectStatus = `${boxes.length} object${boxes.length === 1 ? '' : 's'} detected`;
        showMarkers(poses);
      } catch (e) {
        detectStatus = `detection failed: ${e.message}`;
      }
    } else {
      detectStatus = 'no camera feed — interactions are not verified';
    }
    renderPip();
    if (active) execute(action, poses);
    detecting = false;
    if (queuedAction) { const a = queuedAction; queuedAction = null; detectAndExecute(a); }
  }

  function showMarkers(poses) {
    markers.clear();
    for (const p of poses) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.25, 0.32, 32), new THREE.MeshBasicMaterial({ color: '#00e5ff', transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(p.position.x, 0.02, p.position.z);
      ring.userData.born = performance.now();
      markers.add(ring);
    }
  }

  function renderPip() {
    pipStatus.textContent = detectStatus;
    const r = pip.getBoundingClientRect();
    pipBoxes.width = r.width; pipBoxes.height = r.height;
    const ctx = pipBoxes.getContext('2d');
    ctx.clearRect(0, 0, r.width, r.height);
    ctx.strokeStyle = '#00e5ff'; ctx.lineWidth = 2; ctx.font = '11px system-ui'; ctx.fillStyle = '#00e5ff';
    for (const b of lastBoxes) {
      ctx.strokeRect(b.x * r.width, b.y * r.height, b.w * r.width, b.h * r.height);
      ctx.fillText(`${b.label} ${Math.round(b.confidence * 100)}%`, b.x * r.width + 2, b.y * r.height + 12);
    }
  }

  // human_2 interact
  function interact() {
    if (!active || game.finished) return;
    const target = findInteractionTarget(player, player.yaw, playScene, resolveProxy);
    if (!target) { toast('Nothing within reach — walk up to an object.'); return; }
    toast(`${target.def.name}: checking the physical object…`);
    detectAndExecute(playerAction('interact', target.placed.uid));
  }

  window.addEventListener('keydown', (e) => {
    if (!active || e.target.matches('input, textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'e' || k === ' ') { e.preventDefault(); interact(); return; }
    keys.add(k);
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

  let look = null;
  canvas.addEventListener('pointerdown', (e) => { look = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!look) return;
    player.yaw -= (e.clientX - look.x) * 0.005;
    player.pitch = Math.max(-1.2, Math.min(1.0, player.pitch - (e.clientY - look.y) * 0.005));
    look = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerup', () => (look = null));

  // ---------- loop ----------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (active && game) {
      // movement (player_action: move)
      const fwd = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
      const strafe = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      const turn = (keys.has('arrowleft') || keys.has('q') ? 1 : 0) - (keys.has('arrowright') ? 1 : 0);
      player.yaw += turn * TURN_SPEED * dt;
      const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
      player.x += (fx * fwd - fz * strafe) * WALK_SPEED * dt;
      player.z += (fz * fwd + fx * strafe) * WALK_SPEED * dt;

      // engine tick: walking onto a collectible
      if (game.collectibles.some((c) => !c.collected && !c.hidden && dist2D(c.position, player) <= COLLECT_RANGE)) execute(playerAction('move'), []);
      // periodic detection while playing
      if (!detecting && now - lastDetect > DETECT_EVERY_MS && Date.now() - lastDetect > DETECT_EVERY_MS) detectAndExecute(playerAction('move'));

      const target = game.finished ? null : findInteractionTarget(player, player.yaw, playScene, resolveProxy);
      promptEl.textContent = target ? `${verbFor(target.def)} the ${target.def.name.toLowerCase()} — press E` : '';
      promptEl.hidden = !target;

      for (const m of collectibleMeshes.values()) m.rotation.y += dt * 2;
      for (const ring of markers.children) ring.material.opacity = Math.max(0, 0.8 - (now - ring.userData.born) / 4000);
      if (Math.floor(now / 1000) !== Math.floor((now - dt * 1000) / 1000)) renderStats();
      render();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  function render() {
    camera.position.set(player.x, player.height, player.z);
    camera.rotation.set(player.pitch, player.yaw, 0);
    const w = root.clientWidth, h = root.clientHeight;
    if (!stereo) {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, w, h);
      renderer.render(world, camera);
      return;
    }
    // player_view in side-by-side stereo
    renderer.setScissorTest(true);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const base = camera.position.clone();
    [[-1, 0], [1, w / 2]].forEach(([side, x]) => {
      camera.position.copy(base).addScaledVector(right, (side * IPD) / 2);
      renderer.setViewport(x, 0, w / 2, h);
      renderer.setScissor(x, 0, w / 2, h);
      renderer.render(world, camera);
    });
    camera.position.copy(base);
  }

  // tool_4 translate: enter VR
  function enter() {
    playScene = structuredClone({ proxies: state.virtual_scene.proxies, environment: state.virtual_scene.environment });
    game = createGameState(playScene, resolveProxy);
    Object.assign(player, { x: state.pose.x, z: state.pose.z, yaw: state.pose.yaw, pitch: 0, height: state.pose.height });
    lastBoxes = [];
    detectStatus = 'idle';
    lastDetect = Date.now() - DETECT_EVERY_MS + 1500;
    finishEl.hidden = true;
    markers.clear();
    buildWorld();
    applyGameState();
  }

  return {
    show() {
      active = true;
      pip.querySelectorAll('.feed').forEach((n) => n.remove());
      if (cameraFeed.mode !== 'none') { pip.prepend(feedElement()); if (cameraFeed.mode === 'live') cameraFeed.video.play().catch(() => {}); }
      resize();
      enter();
      renderPip();
    },
    hide() { active = false; keys.clear(); },
  };
}

function verbFor(def) {
  return AFFORDANCE_VERBS_FOR(def);
}
