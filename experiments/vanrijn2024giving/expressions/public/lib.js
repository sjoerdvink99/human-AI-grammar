// Small UI helpers shared by all views.
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || res.statusText);
  return data;
}

export function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = isError ? 'error' : '';
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), isError ? 6000 : 2500);
}

export const participant = () => document.getElementById('participant').value.trim();
export function requireParticipant() {
  const p = participant();
  if (!p) { toast('Enter a participant ID in the header first.', true); document.getElementById('participant').focus(); }
  return p;
}

export const robotImg = (robot, cls = 'robot') => h('img', { class: cls, src: `/images/${robot.file}`, alt: robot.name, title: robot.name });
export const audioEl = (file, opts = {}) => h('audio', { controls: true, preload: 'none', src: `/audio/${file}`, ...opts });

export function shuffle(arr, seedStr = '') {
  let s = [...seedStr].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export const fmt = (v, d = 2) => (v == null ? '–' : Number(v).toFixed(d));

/** Diverging colour for a value in [-1, 1] (loadings, similarities). */
export function divergingColor(v) {
  const x = Math.max(-1, Math.min(1, v));
  const a = Math.abs(x) * 0.75;
  return x >= 0 ? `rgba(37, 99, 235, ${a})` : `rgba(220, 38, 38, ${a})`;
}

/** Image features for visual matching: 8x8 RGB thumbnail + coarse colour histogram (tool_3 input). */
export async function imageFeatures(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = 8;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 8, 8);
  ctx.drawImage(img, 0, 0, 8, 8);
  const px = ctx.getImageData(0, 0, 8, 8).data;
  const thumb = [], hist = new Array(27).fill(0);
  for (let i = 0; i < px.length; i += 4) {
    thumb.push(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255);
    hist[Math.floor(px[i] / 86) * 9 + Math.floor(px[i + 1] / 86) * 3 + Math.floor(px[i + 2] / 86)] += 1 / 64;
  }
  return [...thumb, ...hist.map((v) => v * 4)];
}
