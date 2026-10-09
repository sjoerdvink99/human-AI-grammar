// Application wiring: one view hosting all seven processes of the design. See PLAN.md / README.md.
import type {
  R4Target, R5Mode, R6Path, R7Command, R8Params, R9Sample, R10Field, R12Registration, R13Orientation,
  R14Viewport, R17Sonification, R18Audio, R19Haptic, R20Threshold, R21Safety,
} from './state';
import { createWorld, isBlocked } from './tool3/world';
import { Robot, ROBOT_RADIUS } from './tool3/robot';
import { renderCamera } from './tool3/camera';
import { calibrate } from './tool3/calibrate';
import { evaluateSafety } from './tool3/safety';
import { planPath } from './tool1/planner';
import { pathToCommand } from './tool1/command';
import { defaultRegistration, drawBaseMap, loadBaseMapFromFile, renderFloorPlan, type R11BaseMap } from './tool1/basemap';
import { applyViewport, computeViewport, screenToWorld } from './tool1/viewport';
import { renderHeatmap, renderTrack } from './tool1/layers';
import { legendGradient } from './tool1/colormap';
import { filterSamples } from './tool2/filter';
import { DEFAULT_GRID, interpolateField } from './tool2/interpolate';
import { sonificationMapping, toAudio } from './tool2/sonify';
import { AudioRenderer } from './tool2/audio';
import { HapticActuator } from './tool4/haptic';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- state (named after design identifiers) ----------
const world = createWorld();
const robot = new Robot(world); // owns r1 (pose) and r3 (raw readings)
let r4: R4Target | null = null;
let r5: R5Mode = 'planned';
let r6: R6Path = [];
let r7: R7Command | null = null;
const r8: R8Params = { gain: 0.5, offset: 100, smoothingWindow: 5, outlierZ: 3.5 };
let r9_1: R9Sample[] = [];
let r9_2: R9Sample[] = [];
let r10: R10Field = interpolateField([], { width: world.width, height: world.height, ...DEFAULT_GRID });
let r11: R11BaseMap = renderFloorPlan(world);
const r12: R12Registration = defaultRegistration(world);
let r13: R13Orientation = 'north-up';
let r14: R14Viewport;
let r15: HTMLCanvasElement | null = null;
let r16: HTMLCanvasElement | null = null;
let r17: R17Sonification | null = null;
let r18: R18Audio | null = null;
let r19: R19Haptic | null = null;
let r20: R20Threshold = 90;
let r21: R21Safety = 'safe';

let layersDirty = true;
let simSpeed = 2;

// ---------- canvases ----------
const mapCanvas = $<HTMLCanvasElement>('map');
const mapCtx = mapCanvas.getContext('2d')!;
const cameraCtx = $<HTMLCanvasElement>('camera').getContext('2d')!;
const sparkCtx = $<HTMLCanvasElement>('spark').getContext('2d')!;
let mapSize = { w: 600, h: 400, dpr: 1 };

function resizeMap(): void {
  const rect = $('map-wrap').getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  mapSize = { w: rect.width, h: rect.height, dpr };
  mapCanvas.width = Math.round(rect.width * dpr);
  mapCanvas.height = Math.round(rect.height * dpr);
  layersDirty = true;
}
new ResizeObserver(resizeMap).observe($('map-wrap'));
resizeMap();

// ---------- P3: r1 + r11 + r12 + r13 → r14 ----------
function updateViewport(): void {
  const next = computeViewport(robot.r1, r11, r12, r13, mapSize.w, mapSize.h);
  if (!r14 || JSON.stringify(next) !== JSON.stringify(r14)) {
    r14 = next;
    layersDirty = true;
  }
}

// ---------- P1: human specify r4 + r5 → tool_1 translate r6 → tool_1 translate r7 → tool_3 execute ----------
const MODE_HINT: Record<R5Mode, string> = {
  direct: 'Click the map: the robot drives straight to that point and stops if it hits something.',
  planned: 'Click the map: an obstacle-free path to that point is planned and driven.',
  survey: 'Click the map: the robot sweeps a lawnmower pattern over the rectangle between it and that point.',
};

function specify(target: R4Target): void {
  const msg = $('drive-message');
  msg.textContent = '';
  if (robot.status === 'retreating') {
    msg.textContent = 'Robot is retreating — wait until it is safe.';
    return;
  }
  if (r5 !== 'survey' && isBlocked(world, target.x, target.y, ROBOT_RADIUS)) {
    msg.textContent = 'That target is inside or too close to an obstacle.';
    return;
  }
  r4 = target;
  r6 = planPath(world, robot.r1, r4, r5); // tool_1 translate
  if (!r6.length) {
    msg.textContent = 'No path found to that target.';
    return;
  }
  r7 = pathToCommand(r6, r5); // tool_1 translate
  robot.execute(r7); // tool_3 execute
  $('r7-view').textContent = JSON.stringify(r7, null, 1);
}

mapCanvas.addEventListener('click', (e) => {
  const rect = mapCanvas.getBoundingClientRect();
  const w = screenToWorld(r14, e.clientX - rect.left, e.clientY - rect.top);
  if (w.x < r12.minX || w.y < r12.minY || w.x > r12.maxX || w.y > r12.maxY) return;
  specify(w);
});

document.querySelectorAll<HTMLButtonElement>('#r5-mode button').forEach((b) =>
  b.addEventListener('click', () => {
    r5 = b.dataset.mode as R5Mode;
    document.querySelectorAll('#r5-mode button').forEach((x) => x.classList.toggle('active', x === b));
    $('mode-hint').textContent = MODE_HINT[r5];
  }),
);
$('mode-hint').textContent = MODE_HINT[r5];
$('stop-btn').addEventListener('click', () => {
  robot.stop();
  r6 = [];
});

// ---------- P3 controls ----------
document.querySelectorAll<HTMLButtonElement>('#r13-orientation button').forEach((b) =>
  b.addEventListener('click', () => {
    r13 = b.dataset.orientation as R13Orientation;
    document.querySelectorAll('#r13-orientation button').forEach((x) => x.classList.toggle('active', x === b));
  }),
);
$<HTMLInputElement>('r11-file').addEventListener('change', async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (file) {
    r11 = await loadBaseMapFromFile(file, r12);
    layersDirty = true;
  }
});
$('r11-reset').addEventListener('click', () => {
  r11 = renderFloorPlan(world);
  $<HTMLInputElement>('r11-file').value = '';
});
$('show-r15').addEventListener('change', () => (layersDirty = true));
$('show-r16').addEventListener('change', () => (layersDirty = true));

// ---------- P2: r3 + r8 → tool_3 translate r9_1 → tool_2 modify r9_2 → tool_2 translate r10 ----------
function runProcessing(): void {
  r9_1 = calibrate(robot.r3, r8);
  r9_2 = filterSamples(r9_1, r8);
  r10 = interpolateField(r9_2, { width: world.width, height: world.height, ...DEFAULT_GRID });
  layersDirty = true;
}

function bindRange(id: string, outId: string, set: (v: number) => void, fmt = (v: number) => String(v)): void {
  const input = $<HTMLInputElement>(id);
  const out = $(outId);
  const apply = () => {
    const v = Number(input.value);
    out.textContent = fmt(v);
    set(v);
  };
  input.addEventListener('input', apply);
  apply();
}
bindRange('r8-gain', 'gain-out', (v) => { r8.gain = v; runProcessing(); }, (v) => v.toFixed(2));
bindRange('r8-offset', 'offset-out', (v) => { r8.offset = v; runProcessing(); });
bindRange('r8-window', 'window-out', (v) => { r8.smoothingWindow = v; runProcessing(); });
bindRange('r8-z', 'z-out', (v) => { r8.outlierZ = v; runProcessing(); }, (v) => (v === 0 ? 'off' : v.toFixed(1)));
bindRange('r20', 'r20-out', (v) => { r20 = v; runSafety(); });

// ---------- P7: r9_1 + r20 → tool_3 evaluate r21 → tool_3 execute r1_2 ----------
function runSafety(): void {
  const prev = r21;
  r21 = evaluateSafety(r9_1, r20);
  robot.noteSafety(r21);
  if (robot.retreat(r21)) {
    r6 = robot.command?.waypoints ?? []; // r1_1 → r1_2: the retreat route
    logSafety(`Danger at (${robot.r1.x.toFixed(1)}, ${robot.r1.y.toFixed(1)}) — ${r9_1[r9_1.length - 1].value.toFixed(0)} ppm. Retreating.`);
  } else if (prev !== r21 && r21 === 'caution') {
    logSafety(`Caution: approaching threshold (${r9_1[r9_1.length - 1].value.toFixed(0)} ppm).`);
  }
  const badge = $('r21-badge');
  badge.textContent = r21;
  badge.className = `pill ${r21}`;
}
function logSafety(text: string): void {
  const li = document.createElement('li');
  li.textContent = `t=${robot.elapsed.toFixed(0)}s ${text}`;
  const log = $('safety-log');
  log.prepend(li);
  while (log.children.length > 6) log.lastChild!.remove();
}

// ---------- P6: r9_2 + r10 → r17 → r18 → tool_4 execute r19 ----------
const audio = new AudioRenderer();
const haptic = new HapticActuator($('haptic-indicator'));
audio.onPulse = (a) => {
  r19 = haptic.execute(a); // tool_4 execute: every emitted audio pulse drives one haptic pulse
  $('r19-view').textContent = `vibrate([${r19.join(', ')}]) ${haptic.hasDevice ? '' : '(indicator only)'}`;
};
function runSonification(): void {
  if (!$<HTMLInputElement>('sonify').checked) return;
  r17 = sonificationMapping(r9_2, r10);
  if (!r17) return;
  r18 = toAudio(r17);
  audio.play(r18);
  $('r17-view').textContent = `level ${r17.level.toFixed(2)} → ${r17.frequency.toFixed(0)} Hz, ${r17.pulseRate.toFixed(1)}/s`;
  $('r18-view').textContent = `${r18.frequency} Hz · ${r18.pulseMs} ms on / ${r18.gapMs} ms off`;
}
$('sonify').addEventListener('change', (e) => {
  if ((e.target as HTMLInputElement).checked) runSonification();
  else {
    audio.stop();
    r17 = r18 = null;
    ['r17-view', 'r18-view', 'r19-view'].forEach((id) => ($(id).textContent = '–'));
  }
});
$('mute').addEventListener('change', (e) => (audio.muted = (e.target as HTMLInputElement).checked));

// ---------- misc controls ----------
$<HTMLSelectElement>('sim-speed').addEventListener('change', (e) => (simSpeed = Number((e.target as HTMLSelectElement).value)));
$('export-btn').addEventListener('click', () => {
  const rows = ['t,x,y,raw,calibrated_ppm'];
  robot.r3.forEach((r, i) => rows.push([r.t, r.x.toFixed(2), r.y.toFixed(2), r.raw, r9_1[i]?.value.toFixed(2)].join(',')));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
  a.download = 'samples.csv';
  a.click();
});

// ---------- drawing ----------
function drawMap(): void {
  const ctx = mapCtx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#d6d2c8';
  ctx.fillRect(0, 0, mapCanvas.width, mapCanvas.height);
  applyViewport(ctx, r14);
  drawBaseMap(ctx, r11, r12);

  if (layersDirty) {
    // P4 and P5: r9_2 + r10 + r14 → r15 / r16
    r15 = $<HTMLInputElement>('show-r15').checked ? renderHeatmap(r9_2, r10, r14, mapSize.dpr) : null;
    r16 = $<HTMLInputElement>('show-r16').checked ? renderTrack(r9_2, r10, r14, mapSize.dpr) : null;
    layersDirty = false;
    updateLegend();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (r15) ctx.drawImage(r15, 0, 0);
  if (r16) ctx.drawImage(r16, 0, 0);
  applyViewport(ctx, r14);
  const px = 1 / r14.scale;

  // r6 planned path (remaining) and r4 target
  if (r6.length) {
    // whole planned path (faint) …
    ctx.strokeStyle = 'rgba(31,111,235,0.3)';
    ctx.lineWidth = 1.5 * px;
    ctx.beginPath();
    r6.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  }
  if (robot.command) {
    // … and the part still to drive (dashed)
    ctx.strokeStyle = robot.status === 'retreating' ? '#c0392b' : '#1f6feb';
    ctx.setLineDash([6 * px, 4 * px]);
    ctx.lineWidth = 2 * px;
    ctx.beginPath();
    ctx.moveTo(robot.r1.x, robot.r1.y);
    robot.remaining.forEach((p) => ctx.lineTo(p.x, p.y));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (r4) {
    ctx.strokeStyle = '#1f6feb';
    ctx.lineWidth = 2 * px;
    ctx.beginPath();
    ctx.arc(r4.x, r4.y, 0.7, 0, Math.PI * 2);
    ctx.moveTo(r4.x - 1.1, r4.y);
    ctx.lineTo(r4.x + 1.1, r4.y);
    ctx.moveTo(r4.x, r4.y - 1.1);
    ctx.lineTo(r4.x, r4.y + 1.1);
    ctx.stroke();
  }
  // robot r1
  const { x, y, heading } = robot.r1;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(heading);
  ctx.fillStyle = r21 === 'danger' ? '#c0392b' : r21 === 'caution' ? '#e67e22' : '#1f6feb';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.5 * px;
  ctx.beginPath();
  ctx.moveTo(ROBOT_RADIUS * 1.6, 0);
  ctx.lineTo(-ROBOT_RADIUS, ROBOT_RADIUS);
  ctx.lineTo(-ROBOT_RADIUS * 0.5, 0);
  ctx.lineTo(-ROBOT_RADIUS, -ROBOT_RADIUS);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // camera field-of-view wedge
  ctx.fillStyle = 'rgba(31,111,235,0.12)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.arc(0, 0, 5, -0.65, 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function updateLegend(): void {
  const c = $<HTMLCanvasElement>('legend-bar').getContext('2d')!;
  c.fillStyle = legendGradient(c, 0, 220);
  c.fillRect(0, 0, 220, 12);
  $('legend-min').textContent = r9_2.length ? r10.min.toFixed(0) : '–';
  $('legend-max').textContent = r9_2.length ? r10.max.toFixed(0) : '–';
}

function drawSpark(): void {
  const ctx = sparkCtx;
  const { width: w, height: h } = ctx.canvas;
  ctx.clearRect(0, 0, w, h);
  const n = 120;
  const a = r9_1.slice(-n);
  const b = r9_2.slice(-n);
  if (!a.length) return;
  const max = Math.max(r20 * 1.15, ...a.map((s) => s.value));
  const X = (i: number) => (i / (n - 1)) * (w - 4) + 2;
  const Y = (v: number) => h - 4 - (v / max) * (h - 10);
  ctx.strokeStyle = '#c0392b';
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(0, Y(r20));
  ctx.lineTo(w, Y(r20));
  ctx.stroke();
  ctx.setLineDash([]);
  const line = (s: R9Sample[], color: string, lw: number, offset: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.beginPath();
    s.forEach((p, i) => (i ? ctx.lineTo(X(i + offset), Y(p.value)) : ctx.moveTo(X(i + offset), Y(p.value))));
    ctx.stroke();
  };
  line(a, '#9aa3ad', 1, n - a.length);
  line(b, '#d35400', 2, n - b.length);
}

function updateReadouts(): void {
  const { x, y, heading } = robot.r1;
  $('r1-view').textContent = `x ${x.toFixed(1)} m · y ${y.toFixed(1)} m · heading ${((heading * 180) / Math.PI).toFixed(0)}°`;
  const raw = robot.r3[robot.r3.length - 1];
  $('r3-last').textContent = raw ? `${raw.raw} counts` : '–';
  $('r9_1-last').textContent = r9_1.length ? `${r9_1[r9_1.length - 1].value.toFixed(1)} ppm` : '–';
  $('r9_2-last').textContent = r9_2.length ? `${r9_2[r9_2.length - 1].value.toFixed(1)} ppm` : '–';
  $('r10-stats').textContent = r9_2.length
    ? `min ${r10.min.toFixed(0)} · mean ${r10.mean.toFixed(0)} · max ${r10.max.toFixed(0)} ppm (${r9_2.length} samples)`
    : '–';
  const st = $('robot-status');
  st.textContent = robot.status;
  st.className = `pill ${robot.status}`;
  $('retreat-banner').hidden = robot.status !== 'retreating';
}

// ---------- main loop: tool_3 ticks; each new raw reading triggers P2, P7 and P6 ----------
let lastFrame = performance.now();
let lastPoseKey = '';
function frame(now: number): void {
  const dt = Math.min(0.1, (now - lastFrame) / 1000) * simSpeed;
  lastFrame = now;
  const produced = robot.tick(dt);
  if (produced.length) {
    runProcessing(); // P2
    runSafety(); // P7
    runSonification(); // P6
  }
  updateViewport(); // P3
  drawMap(); // P4/P5 + overlays
  const poseKey = `${robot.r1.x.toFixed(3)},${robot.r1.y.toFixed(3)},${robot.r1.heading.toFixed(3)}`;
  if (poseKey !== lastPoseKey) {
    renderCamera(cameraCtx, world, robot.r1); // r2
    lastPoseKey = poseKey;
  }
  if (produced.length) {
    drawSpark();
    updateReadouts();
  }
  requestAnimationFrame(frame);
}
updateViewport();
renderCamera(cameraCtx, world, robot.r1);
updateReadouts();
requestAnimationFrame(frame);
