import * as THREE from 'three';
import './style.css';
import { AppContext, Mode } from './context';
import { CameraPanel, el } from './ui';
import { MultiCamPanel } from './modes/multicam_panel';
import { manualMode } from './modes/p01_manual';
import { gazeMode } from './modes/p02_gaze';
import { viewfinderMode } from './modes/p03_viewfinder';
import { voiceMode } from './modes/p04_voice';
import { pathMode } from './modes/p05_path';
import { speakerMode } from './modes/p06_speaker';
import { heatMode } from './modes/p07_heat';
import { producerMode } from './modes/p08_producer';
import { rulesMode } from './modes/p09_rules';
import { recordMode } from './modes/p10_record';
import { replayMode } from './modes/p11_replay';
import { mixedMode } from './modes/p12_mixed';

const overviewCanvas = document.getElementById('overview') as HTMLCanvasElement;
const side = document.getElementById('side')!;
const tabs = document.getElementById('tabs')!;
const hint = document.getElementById('hint')!;
const clock = document.getElementById('clock')!;

const ctx = new AppContext(overviewCanvas);
const panel = new CameraPanel(ctx);
const wall = new MultiCamPanel(ctx);

const groups: [string, Mode[]][] = [
  ['Single camera', [manualMode(ctx, panel), gazeMode(ctx, panel), viewfinderMode(ctx, panel), voiceMode(ctx, panel), pathMode(ctx, panel), speakerMode(ctx, panel)]],
  ['Multi-camera', [heatMode(ctx, wall), producerMode(ctx, wall), rulesMode(ctx, wall)]],
  ['Capture', [recordMode(ctx, panel), replayMode(ctx), mixedMode(ctx)]],
];
const modes = groups.flatMap(([, m]) => m);

function setMode(m: Mode) {
  ctx.mode?.unmount?.();
  side.replaceChildren();
  ctx.mode = m;
  m.mount(side);
  side.scrollTop = 0;
  hint.textContent = m.hint;
  ctx.controls.mouseButtons = {
    LEFT: m.orbitLeft === false ? null : THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.DOLLY,
    RIGHT: m.orbitLeft === false ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN,
  };
  tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.key === m.key));
  location.hash = m.key;
}

for (const [title, ms] of groups) {
  const g = el('div', { class: 'tabgroup' }, el('span', { class: 'grouptitle' }, title));
  for (const m of ms) {
    const b = el('button', {}, m.label, el('small', {}, m.processes));
    b.dataset.key = m.key;
    b.addEventListener('click', () => setMode(m));
    g.append(b);
  }
  tabs.append(g);
}

// --- scene-view pointer routing (click = pointer up without dragging)
let downAt: { x: number; y: number } | null = null;
overviewCanvas.addEventListener('pointerdown', (e) => {
  downAt = { x: e.clientX, y: e.clientY };
  ctx.mode.overview?.down?.(e);
});
overviewCanvas.addEventListener('pointermove', (e) => ctx.mode.overview?.move?.(e));
window.addEventListener('pointerup', (e) => {
  if (!downAt) return;
  const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
  downAt = null;
  ctx.mode.overview?.up?.(e);
  if (moved < 5 && e.target === overviewCanvas && e.button === 0) ctx.mode.overview?.click?.(e);
});
overviewCanvas.addEventListener('pointerleave', () => ctx.mode.overview?.leave?.());
overviewCanvas.addEventListener('contextmenu', (e) => e.preventDefault());

// --- main loop: simulate scene_1, run the active process, render the views
let last = performance.now();
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  ctx.sim.update(dt);
  ctx.mode.update(dt);
  ctx.syncLiveCamera();
  ctx.renderer.gl.shadowMap.needsUpdate = true;
  ctx.renderOverview();
  ctx.renderer.gl.shadowMap.autoUpdate = false;
  ctx.mode.render();
  ctx.renderer.gl.shadowMap.autoUpdate = true;
  clock.textContent = `scene t = ${ctx.sim.time.toFixed(1)} s`;
  requestAnimationFrame(frame);
}

setMode(modes.find((m) => m.key === location.hash.slice(1)) ?? modes[0]);
requestAnimationFrame(frame);
