// Rendering of spatial motion (stick figures on a 2D stage) and the playback tool (process 11).
import { jointPositions, samplePose, BONES } from './shared/motion.js';

export const STAGE = { metres: 7, groundPad: 0.45 };

export function makeView(canvas) {
  const W = canvas.width, H = canvas.height;
  const scale = W / STAGE.metres;
  return {
    W, H, scale,
    toScreen: ([x, y]) => [W / 2 + x * scale, H - STAGE.groundPad * scale - y * scale],
    toWorld: ([sx, sy]) => [(sx - W / 2) / scale, (H - STAGE.groundPad * scale - sy) / scale],
  };
}

const portraitCache = new Map();
export function portraitImage(svg) {
  if (!svg) return null;
  if (!portraitCache.has(svg)) {
    const img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    portraitCache.set(svg, img);
  }
  return portraitCache.get(svg);
}

export function drawStage(ctx, view) {
  const { W, H } = view;
  ctx.clearRect(0, 0, W, H);
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#f6f1e7'); g.addColorStop(1, '#ebe2d0');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const [, gy] = view.toScreen([0, 0]);
  ctx.fillStyle = '#d8ccb4'; ctx.fillRect(0, gy, W, H - gy);
  ctx.strokeStyle = '#b9a988'; ctx.lineWidth = 1;
  for (let x = -3; x <= 3; x++) {
    const [sx] = view.toScreen([x, 0]);
    ctx.beginPath(); ctx.moveTo(sx, gy); ctx.lineTo(sx, gy + 6); ctx.stroke();
  }
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v * k));
  return `rgb(${c.join(',')})`;
}

export function drawFigure(ctx, view, pose, { color = '#555555', label = '', portrait = null, alpha = 1, width = 7 } = {}) {
  const j = jointPositions(pose);
  const S = (p) => view.toScreen(p);
  width = Math.max(2, width * view.scale / 100);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const seg = (pts, c, w = width) => {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
    pts.map(S).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  const far = shade(/^#[0-9a-f]{6}$/i.test(color) ? color : '#555555', 0.65);
  seg([j.shoulder, j.lElbow, j.lHand], far);
  seg([j.pelvis, j.lKnee, j.lFoot], far);
  seg([j.pelvis, j.neck], color, width * 1.3);
  seg([j.pelvis, j.rKnee, j.rFoot], color);
  seg([j.shoulder, j.rElbow, j.rHand], color);
  const [hx, hy] = S(j.head);
  const hr = BONES.head * view.scale;
  const img = portraitImage(portrait);
  ctx.beginPath(); ctx.arc(hx, hy, hr, 0, Math.PI * 2);
  if (img && img.complete && img.naturalWidth) {
    ctx.save(); ctx.clip(); ctx.drawImage(img, hx - hr * 1.15, hy - hr * 1.05, hr * 2.3, hr * 2.3); ctx.restore();
    ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke();
  } else {
    ctx.fillStyle = color; ctx.fill();
    const f = pose.facing < 0 ? -1 : 1;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(hx + f * hr * 0.45, hy - hr * 0.15, hr * 0.16, 0, Math.PI * 2); ctx.fill();
  }
  if (label) {
    ctx.fillStyle = '#333'; ctx.font = '12px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(label, hx, hy - hr - 8);
  }
  ctx.restore();
  return j;
}

/** Character display info from setting + portraits. */
export function castInfo(setting, portraits = []) {
  const info = { P: { color: '#6b6b6b', label: 'you' } };
  for (const c of setting?.characters || []) {
    info[c.id] = { color: c.color, label: c.name, portrait: portraits.find((p) => p.character === c.id)?.svg };
  }
  return info;
}

export function drawScene(ctx, view, scene, t, cast, { alpha = {}, labels = true, clear = true } = {}) {
  if (clear) drawStage(ctx, view);
  for (const [id, track] of Object.entries(scene.tracks)) {
    const c = cast[id] || { color: '#777777', label: id };
    drawFigure(ctx, view, samplePose(track, Math.min(t, track.duration)), { ...c, label: labels ? c.label : '', alpha: alpha[id] ?? 1 });
  }
}

/** A single track shown as a one-character scene. */
export const asScene = (track, id = 'P') => (track ? { duration: track.duration, tracks: { [id]: track } } : null);

// ---- looping mini viewers for cards ----
const minis = new Set();
let rafOn = false;
function tick(now) {
  for (const m of minis) {
    if (!m.canvas.isConnected) { minis.delete(m); continue; }
    const s = m.getScene();
    if (!s) continue;
    const t = (now / 1000) % (s.duration + 0.6);
    drawScene(m.ctx, m.view, s, t, m.getCast(), { labels: false });
  }
  if (minis.size) requestAnimationFrame(tick); else rafOn = false;
}
export function miniViewer(canvas, getScene, getCast) {
  minis.add({ canvas, ctx: canvas.getContext('2d'), view: makeView(canvas), getScene, getCast });
  if (!rafOn) { rafOn = true; requestAnimationFrame(tick); }
}

// ---- process 11: [tool execute] scene_motion + motion_sentence -> playback (animation + caption + speech) ----
export function playback(canvas, scene, sentence, cast, { speak = true, onEnd } = {}) {
  const ctx = canvas.getContext('2d'), view = makeView(canvas);
  let start = null, stopped = false;
  if (speak && 'speechSynthesis' in window && sentence) {
    speechSynthesis.cancel();
    speechSynthesis.speak(new SpeechSynthesisUtterance(sentence));
  }
  const frame = (now) => {
    if (stopped) return;
    start ??= now;
    const t = (now - start) / 1000;
    drawScene(ctx, view, scene, t, cast);
    if (sentence) caption(ctx, view, sentence);
    if (t < scene.duration + 0.8) requestAnimationFrame(frame); else onEnd?.();
  };
  requestAnimationFrame(frame);
  return () => { stopped = true; if ('speechSynthesis' in window) speechSynthesis.cancel(); };
}

function caption(ctx, view, text) {
  ctx.save();
  ctx.font = '16px Georgia, serif';
  const words = text.split(/\s+/), lines = [];
  let line = '';
  for (const w of words) {
    const test = line ? line + ' ' + w : w;
    if (ctx.measureText(test).width > view.W - 80) { lines.push(line); line = w; } else line = test;
  }
  lines.push(line);
  const h = lines.length * 22 + 16;
  ctx.fillStyle = 'rgba(30,25,20,0.78)';
  ctx.fillRect(20, 14, view.W - 40, h);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center';
  lines.forEach((l, i) => ctx.fillText(l, view.W / 2, 14 + 26 + i * 22));
  ctx.restore();
}
