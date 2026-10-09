// @ts-check
/**
 * Wires the seven processes of design.json into one control loop that runs
 * every animation frame: P1 → P2 → P7 → P3 → P4/P5 → P6.
 */
import { createState } from './state.js';
import {
  translateHandToDummyProbe, translateDummyProbeToCommand, executeRobotCommand, OPERATOR_WORKSPACE,
} from './p1_teleop.js';
import { translateTorquesToForce, modifyForceFilter, translateForceDeviation } from './p2_force.js';
import {
  VIEW, MONITOR, MARKERS, SCENE_WORLD, worldToScene, projectPoint,
  detectScreenMarkers, monitorHomography, translateVisualAnchor,
} from './p3_anchor.js';
import { translateBar } from './p4_bar.js';
import { translateArrow } from './p5_arrow.js';
import {
  translateVibrationPattern, translateDriveSignal, executeWristVibration, WristActuator,
} from './p6_vibration.js';
import { evaluateForceLimit, executeRetract } from './p7_safety.js';
import { renderUltrasound, US } from './ultrasound.js';
import { ROBOT, probeAxis } from './sim/kinematics.js';
import { surfaceZ, BODY } from './sim/phantom.js';
import { deviationColor } from './feedback_style.js';

const state = createState();
const actuator = new WristActuator();

/** @template {HTMLElement} T @param {string} id @returns {T} */
const $ = (id) => /** @type {T} */ (/** @type {unknown} */ (document.getElementById(id)));
/** @param {string} id */
const ctx2d = (id) => /** @type {CanvasRenderingContext2D} */ (/** @type {HTMLCanvasElement} */ ($(id)).getContext('2d'));

const roomCtx = ctx2d('room');
const overlayCtx = ctx2d('overlay');
const sceneCtx = ctx2d('scene');
const usCtx = ctx2d('us');
const padCtx = ctx2d('pad');
const plotCtx = ctx2d('plot');
const waveCtx = ctx2d('wave');
const monitorEl = $('monitor');
const viewEl = $('view');

// ---------------------------------------------------------------- markers
/** Draw an ArUco-like 6×6 binary marker for each id (fixed patterns). */
for (const el of document.querySelectorAll('#monitor .marker')) {
  const id = Number(/** @type {HTMLElement} */ (el).dataset.id);
  const m = MARKERS[id];
  const div = /** @type {HTMLElement} */ (el);
  div.style.left = `${m.x - 28}px`;
  div.style.top = `${m.y - 28}px`;
  const c = document.createElement('canvas');
  c.width = 8; c.height = 8;
  const g = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
  g.fillStyle = '#000';
  g.fillRect(0, 0, 8, 8);
  g.fillStyle = '#fff';
  let seed = 0x9e3779b1 ^ ((id + 1) * 2654435761);
  for (let y = 1; y < 7; y++) for (let x = 1; x < 7; x++) {
    seed = (Math.imul(seed, 1103515245) + 12345) | 0;
    if ((seed >>> 16) & 1) g.fillRect(x, y, 1, 1);
  }
  div.appendChild(c);
}

// ---------------------------------------------------------------- [human specify]: hand_motion + control_mode
const pad = /** @type {HTMLCanvasElement} */ ($('pad'));
const PAD_PX_PER_M = 1000;
/** @type {{x:number,y:number}|null} */
let dragLast = null;
/** @type {{x:number,y:number}|null} */
let handCursor = null;
pad.addEventListener('pointerdown', (e) => {
  pad.setPointerCapture(e.pointerId);
  dragLast = { x: e.offsetX, y: e.offsetY };
  handCursor = { ...dragLast };
});
pad.addEventListener('pointermove', (e) => {
  if (!dragLast) return;
  state.hand_motion.dx += (e.offsetX - dragLast.x) / PAD_PX_PER_M;
  state.hand_motion.dz -= (e.offsetY - dragLast.y) / PAD_PX_PER_M;
  dragLast = { x: e.offsetX, y: e.offsetY };
  handCursor = { ...dragLast };
});
const endDrag = () => { dragLast = null; handCursor = null; };
pad.addEventListener('pointerup', endDrag);
pad.addEventListener('pointercancel', endDrag);
pad.addEventListener('wheel', (e) => {
  e.preventDefault();
  state.hand_motion.dtheta += -e.deltaY * 0.0015;
}, { passive: false });

/** @type {Set<string>} */
const keys = new Set();
/** @type {import('./state.js').ControlMode|null} */
let modeBeforeSpace = null;
/** @param {import('./state.js').ControlMode} m */
function setMode(m) {
  state.control_mode = m;
  for (const b of document.querySelectorAll('#mode button')) b.classList.toggle('on', /** @type {HTMLElement} */ (b).dataset.mode === m);
}
for (const b of document.querySelectorAll('#mode button')) {
  b.addEventListener('click', () => setMode(/** @type {any} */ (/** @type {HTMLElement} */ (b).dataset.mode)));
}
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'q', 'e', 'Q', 'E'].includes(e.key)) { keys.add(e.key.toLowerCase()); e.preventDefault(); }
  if (e.key === '1') setMode('coarse');
  if (e.key === '2') setMode('fine');
  if (e.key === '3') setMode('clutch');
  if (e.key === ' ' && !e.repeat) { e.preventDefault(); modeBeforeSpace = state.control_mode; setMode('clutch'); }
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.key.toLowerCase());
  if (e.key === ' ' && modeBeforeSpace) { setMode(modeBeforeSpace); modeBeforeSpace = null; }
});
window.addEventListener('blur', () => keys.clear());

/** Keyboard-held motion contributes to hand_motion each tick. @param {number} dt */
function keyboardMotion(dt) {
  const v = 0.06, w = 0.6;
  if (keys.has('arrowleft')) state.hand_motion.dx -= v * dt;
  if (keys.has('arrowright')) state.hand_motion.dx += v * dt;
  if (keys.has('arrowup')) state.hand_motion.dz += v * dt;
  if (keys.has('arrowdown')) state.hand_motion.dz -= v * dt;
  if (keys.has('q')) state.hand_motion.dtheta -= w * dt;
  if (keys.has('e')) state.hand_motion.dtheta += w * dt;
}

// ---------------------------------------------------------------- instruction inputs
/** @param {string} id @param {(v:number)=>void} set @param {(v:number)=>string} fmt */
function bindSlider(id, set, fmt) {
  const input = /** @type {HTMLInputElement} */ ($(id));
  const out = $(`${id}-out`);
  const apply = () => { const v = Number(input.value); set(v); out.textContent = fmt(v); };
  input.addEventListener('input', apply);
  apply();
}
bindSlider('target', (v) => { state.target_force = v; }, (v) => `${v.toFixed(1)} N`);
bindSlider('max', (v) => { state.max_force = v; }, (v) => `${v} N`);
const headBase = { yaw: 0, pitch: 0, x: 0, z: 0 };
bindSlider('yaw', (v) => { headBase.yaw = (v * Math.PI) / 180; }, (v) => `${v}°`);
bindSlider('pitch', (v) => { headBase.pitch = (v * Math.PI) / 180; }, (v) => `${v}°`);
bindSlider('hx', (v) => { headBase.x = v; }, (v) => `${v.toFixed(2)} m`);
bindSlider('hz', (v) => { headBase.z = v; }, (v) => `${v.toFixed(2)} m`);
const swayEl = /** @type {HTMLInputElement} */ ($('sway'));

for (const b of document.querySelectorAll('#placement button')) {
  b.addEventListener('click', () => {
    state.placement = /** @type {any} */ (/** @type {HTMLElement} */ (b).dataset.placement);
    for (const o of document.querySelectorAll('#placement button')) o.classList.toggle('on', o === b);
  });
}
/** @param {string} id @param {'bar'|'arrow'|'vibration'} key */
function bindToggle(id, key) {
  const el = /** @type {HTMLInputElement} */ ($(id));
  el.addEventListener('change', () => { state.feedback[key] = el.checked; });
}
bindToggle('fb-bar', 'bar');
bindToggle('fb-arrow', 'arrow');
bindToggle('fb-vib', 'vibration');

const actuatorBtn = $('actuator');
actuatorBtn.addEventListener('click', async () => {
  if (actuator.enabled) await actuator.disable(); else await actuator.enable();
  actuatorBtn.classList.toggle('on', actuator.enabled);
  actuatorBtn.textContent = actuator.enabled ? 'Wrist actuator connected (audio out)' : 'Connect wrist actuator (audio out)';
});

// ---------------------------------------------------------------- fit the 960×600 headset view into its column
function fitView() {
  const wrap = $('view-wrap');
  const s = Math.min(1.4, wrap.clientWidth / VIEW.w);
  viewEl.style.transform = `scale(${s})`;
  wrap.style.height = `${VIEW.h * s}px`;
}
window.addEventListener('resize', fitView);
fitView();

// ---------------------------------------------------------------- rendering helpers
/** @param {number[]} H */
const matrix3d = (H) => `matrix3d(${H[0]},${H[3]},0,${H[6]},${H[1]},${H[4]},0,${H[7]},0,0,1,0,${H[2]},${H[5]},0,${H[8]})`;

/** Operator's room seen through the headset: wall, desk, monitor bezel. @param {import('./state.js').HeadPose} head */
function drawRoom(head) {
  const g = roomCtx;
  const grad = g.createLinearGradient(0, 0, 0, VIEW.h);
  grad.addColorStop(0, '#2b2f36');
  grad.addColorStop(1, '#1b1e23');
  g.fillStyle = grad;
  g.fillRect(0, 0, VIEW.w, VIEW.h);
  /** @param {{x:number,y:number,z:number}[]} pts @param {string} fill */
  const poly = (pts, fill) => {
    const p = pts.map((P) => projectPoint(head, P));
    if (p.some((q) => q.depth <= 0.02)) return;
    g.beginPath();
    p.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)));
    g.closePath();
    g.fillStyle = fill;
    g.fill();
  };
  const deskY = MONITOR.cy - MONITOR.height / 2 - 0.12;
  poly([{ x: -1.2, y: deskY, z: 0.35 }, { x: 1.2, y: deskY, z: 0.35 }, { x: 1.2, y: deskY, z: 1.3 }, { x: -1.2, y: deskY, z: 1.3 }], '#3a3128');
  // monitor stand + bezel
  poly([{ x: -0.04, y: deskY, z: MONITOR.cz + 0.05 }, { x: 0.04, y: deskY, z: MONITOR.cz + 0.05 }, { x: 0.04, y: MONITOR.cy, z: MONITOR.cz + 0.05 }, { x: -0.04, y: MONITOR.cy, z: MONITOR.cz + 0.05 }], '#111');
  const bw = MONITOR.width / 2 + 0.02, bh = MONITOR.height / 2 + 0.02, bz = MONITOR.cz + 0.001;
  poly([{ x: MONITOR.cx - bw, y: MONITOR.cy + bh, z: bz }, { x: MONITOR.cx + bw, y: MONITOR.cy + bh, z: bz }, { x: MONITOR.cx + bw, y: MONITOR.cy - bh, z: bz }, { x: MONITOR.cx - bw, y: MONITOR.cy - bh, z: bz }], '#0a0a0a');
}

/** Remote camera view of the robot and patient. */
function drawScene() {
  const g = sceneCtx;
  const W = g.canvas.width, H = g.canvas.height;
  g.fillStyle = '#18222e';
  g.fillRect(0, 0, W, H);
  // table
  const t0 = worldToScene(SCENE_WORLD.xMin, 0);
  g.fillStyle = '#3b4652';
  g.fillRect(0, t0.y, W, H - t0.y);
  // patient body
  g.beginPath();
  const b0 = worldToScene(BODY.xMin, 0);
  g.moveTo(b0.x, b0.y);
  for (let x = BODY.xMin; x <= BODY.xMax + 1e-9; x += 0.004) {
    const p = worldToScene(x, surfaceZ(x));
    g.lineTo(p.x, p.y);
  }
  const b1 = worldToScene(BODY.xMax, 0);
  g.lineTo(b1.x, b1.y);
  g.closePath();
  g.fillStyle = '#c49a7c';
  g.fill();
  // robot pedestal
  const base = worldToScene(ROBOT.base.x, ROBOT.base.z);
  g.fillStyle = '#5a6573';
  g.fillRect(base.x - 22, base.y, 44, t0.y - base.y);
  // commanded pose (ghost)
  const cmd = state.robot_command;
  if (cmd) drawProbe(g, cmd.target, true);
  // arm
  const q = state.robot_pose.q;
  const [l1, l2] = ROBOT.links;
  const a1 = q[0], a12 = q[0] + q[1];
  const pts = [
    ROBOT.base,
    { x: ROBOT.base.x + l1 * Math.cos(a1), z: ROBOT.base.z + l1 * Math.sin(a1) },
  ];
  pts.push({ x: pts[1].x + l2 * Math.cos(a12), z: pts[1].z + l2 * Math.sin(a12) });
  const tip = state.robot_pose.tip;
  const ax = probeAxis(tip.theta);
  const probeTop = { x: tip.x - 0.065 * ax.x, z: tip.z - 0.065 * ax.z };
  pts.push(probeTop);
  g.lineCap = 'round';
  g.strokeStyle = '#d0d7de';
  for (let i = 0; i < pts.length - 1; i++) {
    const p = worldToScene(pts[i].x, pts[i].z), r = worldToScene(pts[i + 1].x, pts[i + 1].z);
    g.lineWidth = i === 2 ? 14 : 22 - i * 4;
    g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(r.x, r.y); g.stroke();
  }
  g.fillStyle = '#8b949e';
  for (const p of pts.slice(0, 3)) {
    const s = worldToScene(p.x, p.z);
    g.beginPath(); g.arc(s.x, s.y, 10, 0, Math.PI * 2); g.fill();
  }
  drawProbe(g, tip, false);
  if (state.safety.latched) {
    g.fillStyle = '#f85149';
    g.font = 'bold 22px system-ui';
    g.fillText('FORCE LIMIT — RETRACTED', 16, 32);
  }
}

/** @param {CanvasRenderingContext2D} g @param {import('./state.js').TipPose} tip @param {boolean} ghost */
function drawProbe(g, tip, ghost) {
  const p = worldToScene(tip.x, tip.z);
  const len = 0.065 * (g.canvas.width / (SCENE_WORLD.xMax - SCENE_WORLD.xMin));
  g.save();
  g.translate(p.x, p.y);
  g.rotate(-tip.theta);
  // local frame: probe extends from (0,0) (tip) up along −y
  if (ghost) {
    g.setLineDash([6, 5]);
    g.strokeStyle = 'rgba(88,166,255,0.9)';
    g.lineWidth = 2;
    g.strokeRect(-11, -len, 22, len);
  } else {
    g.fillStyle = '#e6edf3';
    g.fillRect(-9, -len, 18, len - 6);
    g.fillStyle = '#58a6ff';
    g.fillRect(-12, -8, 24, 8);
  }
  g.restore();
}

const usOff = document.createElement('canvas');
usOff.width = US.cols; usOff.height = US.rows;
const usOffCtx = /** @type {CanvasRenderingContext2D} */ (usOff.getContext('2d'));
const usImage = usOffCtx.createImageData(US.cols, US.rows);
let coupling = 0;

function drawUltrasound() {
  usOffCtx.putImageData(/** @type {ImageData} */ (state.ultrasound_image), 0, 0);
  const g = usCtx;
  g.imageSmoothingEnabled = true;
  g.drawImage(usOff, 0, 0, g.canvas.width, g.canvas.height);
  g.fillStyle = '#9fb3c8';
  g.font = '14px ui-monospace, Menlo, monospace';
  const depthCm = Math.round(US.depth * 100);
  for (let cm = 0; cm <= depthCm; cm++) {
    const y = (cm / depthCm) * (g.canvas.height - 1);
    g.fillRect(g.canvas.width - 10, y, 10, 1);
    if (cm % 2 === 0 && cm) g.fillText(`${cm}cm`, g.canvas.width - 52, y + 5);
  }
}

/** @type {{t:number, raw:number, filt:number}[]} */
const history = [];
function drawPlot() {
  const g = plotCtx, W = g.canvas.width, H = g.canvas.height;
  g.clearRect(0, 0, W, H);
  const fMax = Math.max(state.max_force * 1.15, 10);
  const y = (/** @type {number} */ f) => H - 6 - (Math.max(0, f) / fMax) * (H - 12);
  g.fillStyle = 'rgba(63,185,80,0.18)';
  g.fillRect(0, y(state.target_force + state.tolerance), W, y(state.target_force - state.tolerance) - y(state.target_force + state.tolerance));
  g.strokeStyle = '#3fb950'; g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, y(state.target_force)); g.lineTo(W, y(state.target_force)); g.stroke();
  g.strokeStyle = '#f85149'; g.setLineDash([4, 4]);
  g.beginPath(); g.moveTo(0, y(state.max_force)); g.lineTo(W, y(state.max_force)); g.stroke();
  g.setLineDash([]);
  const t1 = state.time, t0 = t1 - 10;
  const x = (/** @type {number} */ t) => ((t - t0) / 10) * W;
  for (const [key, color, width] of /** @type {const} */ ([['raw', 'rgba(139,148,158,0.7)', 1], ['filt', '#58a6ff', 2]])) {
    g.strokeStyle = color; g.lineWidth = width;
    g.beginPath();
    history.forEach((h, i) => (i ? g.lineTo(x(h.t), y(h[key])) : g.moveTo(x(h.t), y(h[key]))));
    g.stroke();
  }
  g.fillStyle = '#8b949e'; g.font = '10px ui-monospace, Menlo, monospace';
  g.fillText('force_1 (raw) · force_2 (filtered) · last 10 s', 6, 12);
}

/** @type {number[]} */
const gainHistory = [];
function drawWave() {
  const g = waveCtx, W = g.canvas.width, H = g.canvas.height;
  g.clearRect(0, 0, W, H);
  const mid = H / 2;
  g.strokeStyle = '#30363d';
  g.beginPath(); g.moveTo(0, mid); g.lineTo(W, mid); g.stroke();
  // drive_signal: carrier inside the envelope, last ~1 s scrolling
  const color = state.vibration_pattern.kind === 'continuous' ? '#f85149' : '#d29922';
  g.strokeStyle = color; g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < gainHistory.length; i++) {
    const amp = gainHistory[i] * (H / 2 - 4);
    const xx = (i / 60) * W;
    g.moveTo(xx, mid - amp); g.lineTo(xx, mid + amp);
  }
  g.stroke();
  g.fillStyle = '#8b949e'; g.font = '10px ui-monospace, Menlo, monospace';
  const p = state.vibration_pattern;
  g.fillText(`drive_signal · ${p.kind === 'none' ? 'silent' : `${p.carrierHz} Hz carrier${p.kind === 'pulse' ? `, ${p.pulseHz.toFixed(1)} Hz pulses` : ''}`}`, 6, 12);
}

function drawPad() {
  const g = padCtx, W = g.canvas.width, H = g.canvas.height;
  g.clearRect(0, 0, W, H);
  const Wk = OPERATOR_WORKSPACE;
  const toPad = (/** @type {number} */ x, /** @type {number} */ z) => ({ x: W / 2 + x * PAD_PX_PER_M, y: H - 10 - (z - Wk.zMin) * PAD_PX_PER_M });
  g.strokeStyle = '#1c2330'; g.lineWidth = 1;
  for (let x = -0.15; x <= 0.15001; x += 0.05) { const p = toPad(x, 0); g.beginPath(); g.moveTo(p.x, 0); g.lineTo(p.x, H); g.stroke(); }
  for (let z = 0; z <= 0.2001; z += 0.05) { const p = toPad(0, z); g.beginPath(); g.moveTo(0, p.y); g.lineTo(W, p.y); g.stroke(); }
  const d = state.dummy_probe_pose;
  const p = toPad(d.x, d.z);
  g.save();
  g.translate(p.x, p.y);
  g.rotate(-d.theta);
  g.fillStyle = state.control_mode === 'clutch' ? '#484f58' : '#e6edf3';
  g.fillRect(-7, -46, 14, 40);
  g.fillStyle = '#58a6ff';
  g.fillRect(-10, -6, 20, 6);
  g.restore();
  if (handCursor) {
    g.strokeStyle = '#d29922'; g.lineWidth = 2;
    g.beginPath(); g.arc(handCursor.x, handCursor.y, 9, 0, Math.PI * 2); g.stroke();
  }
  g.fillStyle = '#8b949e'; g.font = '10px ui-monospace, Menlo, monospace';
  g.fillText(`dummy probe · ${state.control_mode}${state.control_mode === 'clutch' ? ' (robot holds)' : ''}`, 6, 12);
}

/** @param {import('./state.js').Marker[]} markers */
function drawMarkerDetections(markers) {
  const g = overlayCtx;
  g.strokeStyle = 'rgba(0,229,255,0.9)'; g.lineWidth = 1.5;
  for (const m of markers) {
    g.strokeRect(m.x - 7, m.y - 7, 14, 14);
    g.fillStyle = 'rgba(0,229,255,0.9)'; g.font = '10px ui-monospace, Menlo, monospace';
    g.fillText(`#${m.id}`, m.x + 9, m.y - 8);
  }
}

// ---------------------------------------------------------------- telemetry panels
const torqueRows = ['τ1', 'τ2', 'τ3'].map((name) => {
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = `<span>${name}</span><div class="track"><div class="mid"></div><div class="fill"></div></div><span class="val"></span>`;
  $('torques').appendChild(row);
  return { fill: /** @type {HTMLElement} */ (row.querySelector('.fill')), val: /** @type {HTMLElement} */ (row.querySelector('.val')) };
});

/** @param {HTMLElement} el @param {string} text @param {''|'ok'|'warn'|'bad'} cls */
function chip(el, text, cls) {
  el.textContent = text;
  el.className = `chip ${cls}`;
}

let lastPanel = 0;
function updatePanels() {
  if (state.time - lastPanel < 0.1) return;
  lastPanel = state.time;
  const d = state.dummy_probe_pose;
  $('dummy-readout').textContent = `dummy_probe_pose  x ${(d.x * 100).toFixed(1)} cm  z ${(d.z * 100).toFixed(1)} cm  tilt ${((d.theta * 180) / Math.PI).toFixed(0)}°`;
  const f = state.force_raw;
  $('force-readout').textContent =
    `force_1  ${f.axial.toFixed(2)} N  (fx ${f.fx.toFixed(1)}, fz ${f.fz.toFixed(1)})\n` +
    `force_2  ${state.force.toFixed(2)} N\n` +
    `force_deviation  ${state.force_deviation >= 0 ? '+' : ''}${state.force_deviation.toFixed(2)} N`;
  const p = state.vibration_pattern;
  $('vib-readout').textContent = `vibration_pattern\n kind ${p.kind}  amp ${p.amplitude.toFixed(2)}\n carrier ${p.carrierHz} Hz  pulse ${p.pulseHz.toFixed(1)} Hz`;
  state.joint_torques.forEach((t, i) => {
    const r = torqueRows[i];
    const frac = Math.max(-1, Math.min(1, t / 15));
    r.fill.style.left = frac >= 0 ? '50%' : `${50 + frac * 50}%`;
    r.fill.style.width = `${Math.abs(frac) * 50}%`;
    r.val.textContent = `${t >= 0 ? '+' : ''}${t.toFixed(2)} N·m`;
  });
  $('command').textContent = `robot_command ${JSON.stringify(state.robot_command, (k, v) => (typeof v === 'number' && k !== 'seq' ? Math.round(v * 10000) / 10000 : v), 1)}\nforce_limit_check: ${state.force_limit_check}  (retracts: ${state.safety.retracts})`;
  const contact = state.force > 0.5;
  chip($('chip-contact'), contact ? `contact ${state.force.toFixed(1)} N · coupling ${(coupling * 100).toFixed(0)}%` : 'no contact', contact ? (Math.abs(state.force_deviation) <= state.tolerance ? 'ok' : 'warn') : '');
  chip($('chip-safety'), state.safety.latched ? 'force limit exceeded — retracted, lift the probe' : 'force limit ok', state.safety.latched ? 'bad' : 'ok');
  chip($('chip-markers'), `markers ${state.screen_markers.length}/4${state.visual_anchor && !state.visual_anchor.tracked ? ' — anchor lost, head-locked fallback' : ''}`, state.screen_markers.length === 4 ? 'ok' : 'warn');
  $('us-readout').textContent = `coupling ${(coupling * 100).toFixed(0)}%   depth ${Math.round(US.depth * 100)} cm   ${state.force.toFixed(1)} N`;
}

// ---------------------------------------------------------------- control loop
let seq = 0;
let frame = 0;
let last = performance.now();

/** @param {number} now */
function tick(now) {
  const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
  last = now;
  state.time += dt;
  frame++;

  // ===== Process 1: teleoperation =====
  keyboardMotion(dt);
  const hand = state.hand_motion;
  state.dummy_probe_pose = translateHandToDummyProbe(state.dummy_probe_pose, hand, state.control_mode);
  state.hand_motion = { dx: 0, dz: 0, dtheta: 0 };
  state.robot_command = translateDummyProbeToCommand(state.dummy_probe_pose, state.control_mode, seq++, state.time);
  const exec = executeRobotCommand(state.robot_pose, state.robot_command, dt, state.safety);
  state.robot_pose = exec.robot_pose;
  state.joint_torques = exec.joint_torques;
  if (frame % 2 === 0 || !state.ultrasound_image) {
    coupling = renderUltrasound(state.robot_pose.tip, exec.trueForce, usImage, state.time);
    state.ultrasound_image = usImage;
  }

  // ===== Process 2: force estimation =====
  state.force_raw = translateTorquesToForce(state.joint_torques, state.robot_pose.q, state.robot_pose.tip.theta);
  state.force = modifyForceFilter(state.force, state.force_raw.axial, dt);
  state.force_deviation = translateForceDeviation(state.force, state.target_force);

  // ===== Process 7: force limit safety =====
  state.force_limit_check = evaluateForceLimit(state.force_raw.axial, state.max_force);
  state.robot_pose = executeRetract(state.force_limit_check, state.robot_pose, state.safety); // robot_pose_2

  // ===== Process 3: visual anchor =====
  const sway = swayEl.checked;
  state.head_pose = {
    x: headBase.x + (sway ? 0.012 * Math.sin(state.time * 0.7) : 0),
    y: sway ? 0.006 * Math.sin(state.time * 1.1 + 1) : 0,
    z: headBase.z,
    yaw: headBase.yaw + (sway ? 0.02 * Math.sin(state.time * 0.5 + 2) : 0),
    pitch: headBase.pitch + (sway ? 0.012 * Math.sin(state.time * 0.8) : 0),
  };
  state.screen_markers = detectScreenMarkers(state.head_pose);
  state.visual_anchor = translateVisualAnchor(state.robot_pose, state.screen_markers, state.head_pose, state.placement);

  // render the headset view (room + monitor) and the monitor's content
  drawRoom(state.head_pose);
  monitorEl.style.transform = matrix3d(monitorHomography(state.head_pose));
  drawScene();
  drawUltrasound();
  overlayCtx.clearRect(0, 0, VIEW.w, VIEW.h);
  drawMarkerDetections(state.screen_markers);

  // ===== Process 4: bar  /  Process 5: arrow =====
  const anchor = state.visual_anchor;
  if (state.feedback.bar) {
    translateBar(overlayCtx, state.force, state.force_deviation, anchor, { target: state.target_force, max: state.max_force, tol: state.tolerance });
  }
  if (state.feedback.arrow) {
    translateArrow(overlayCtx, state.force, state.force_deviation, anchor, state.tolerance, state.feedback.bar ? (anchor.placement === 'image' ? -52 : 52) : 0);
  }
  if (!anchor.tracked) {
    overlayCtx.fillStyle = '#d29922';
    overlayCtx.font = '13px system-ui';
    overlayCtx.textAlign = 'center';
    overlayCtx.fillText('screen markers lost — head-locked', anchor.x, anchor.y - 110);
    overlayCtx.textAlign = 'start';
  }

  // ===== Process 6: wrist vibration =====
  state.vibration_pattern = state.feedback.vibration
    ? translateVibrationPattern(state.force, state.force_deviation, state.tolerance)
    : { kind: 'none', carrierHz: 0, pulseHz: 0, amplitude: 0 };
  const drive = translateDriveSignal(state.vibration_pattern, state.time);
  state.drive_signal = { gain: drive.gain, carrierHz: drive.carrierHz };
  state.wrist_vibration = executeWristVibration(drive, state.vibration_pattern, actuator);
  const wrist = $('wrist');
  const amp = state.wrist_vibration * 3;
  wrist.style.transform = `translate(${(Math.random() - 0.5) * amp}px, ${(Math.random() - 0.5) * amp}px)`;
  wrist.style.borderColor = state.wrist_vibration > 0 ? deviationColor(state.force_deviation, state.tolerance) : '';
  gainHistory.push(state.wrist_vibration);
  if (gainHistory.length > 60) gainHistory.shift();

  history.push({ t: state.time, raw: state.force_raw.axial, filt: state.force });
  while (history.length && history[0].t < state.time - 10) history.shift();

  drawPad();
  drawPlot();
  drawWave();
  updatePanels();
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
