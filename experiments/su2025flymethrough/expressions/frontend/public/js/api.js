// Shared client state, API helpers and job polling.
export const ctx = { pid: null, state: null, listeners: new Set() };

export function onState(fn) { ctx.listeners.add(fn); }

export async function api(path, opts = {}) {
  const init = { ...opts };
  if (opts.json !== undefined) {
    init.body = JSON.stringify(opts.json);
    init.headers = { 'Content-Type': 'application/json' };
    delete init.json;
  }
  const r = await fetch(path, init);
  const body = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (!r.ok) throw new Error(body?.detail ? (typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail)) : r.statusText);
  return body;
}

export const P = (rest = '') => `/api/projects/${ctx.pid}${rest}`;
export const fileUrl = (rel) => `/api/projects/${ctx.pid}/files/${rel}`;

export async function refresh() {
  if (!ctx.pid) { ctx.state = null; } else { ctx.state = await api(P()); }
  for (const fn of ctx.listeners) fn(ctx.state);
  return ctx.state;
}

export function setState(s) { ctx.state = s; for (const fn of ctx.listeners) fn(s); }

/** Poll a background job until it finishes; onUpdate receives each snapshot. */
export async function waitJob(id, onUpdate = () => {}) {
  for (;;) {
    const j = await api(`/api/jobs/${id}`);
    onUpdate(j);
    if (j.status !== 'running') {
      if (j.status === 'error') throw new Error(j.error);
      return j;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
}

export function renderJob(el, logEl, j) {
  const pct = Math.round((j.progress || 0) * 100);
  const secs = Math.round(((j.finished || Date.now() / 1000) - j.started));
  el.innerHTML = `<div><b>${j.stage || j.kind}</b> · ${j.status} · ${secs}s</div>
    <div class="progress"><div style="width:${pct}%"></div></div>
    <div class="muted">${escapeHtml(j.error || j.message || '')}</div>`;
  if (logEl) { logEl.textContent = (j.log || []).slice(-60).join('\n'); logEl.scrollTop = logEl.scrollHeight; }
}

let toastTimer;
export function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = ''), err ? 6000 : 2500);
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function typeColor(type) {
  const palette = ['#e6553a', '#2f8fd8', '#f2b134', '#7c5cd6', '#22a884', '#d6428f', '#8c6d31', '#4d4d4d'];
  const i = (ctx.state?.object_types || []).indexOf(type);
  return i >= 0 ? palette[i % palette.length] : '#999';
}

/** Draw a frame with polygons (and optional points) onto a canvas. */
export function loadImage(url) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
}

export function drawOverlay(canvas, img, { polys = [], points = [], scale = 1, crop = null } = {}) {
  const g = canvas.getContext('2d');
  const sx = crop ? crop[0] : 0, sy = crop ? crop[1] : 0;
  const sw = crop ? crop[2] : img.naturalWidth, sh = crop ? crop[3] : img.naturalHeight;
  canvas.width = Math.round(sw * scale); canvas.height = Math.round(sh * scale);
  g.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  const T = (x, y) => [(x - sx) * scale, (y - sy) * scale];
  for (const p of polys) {
    if (!p.poly || p.poly.length < 3) continue;
    g.beginPath();
    p.poly.forEach(([x, y], i) => { const [a, b] = T(x, y); i ? g.lineTo(a, b) : g.moveTo(a, b); });
    g.closePath();
    g.globalAlpha = p.fillAlpha ?? 0.3; g.fillStyle = p.color; g.fill();
    g.globalAlpha = 1; g.lineWidth = p.width ?? 2; g.strokeStyle = p.color;
    if (p.dashed) g.setLineDash([5, 4]); else g.setLineDash([]);
    g.stroke(); g.setLineDash([]);
    if (p.label) {
      const cx = p.poly.reduce((s, q) => s + q[0], 0) / p.poly.length, cy = p.poly.reduce((s, q) => s + q[1], 0) / p.poly.length;
      const [a, b] = T(cx, cy);
      g.font = '600 12px system-ui'; g.lineWidth = 3; g.strokeStyle = '#000'; g.strokeText(p.label, a - 8, b + 4);
      g.fillStyle = '#fff'; g.fillText(p.label, a - 8, b + 4);
    }
  }
  for (const pt of points) {
    const [a, b] = T(pt.x, pt.y);
    g.beginPath(); g.arc(a, b, 6, 0, Math.PI * 2);
    g.fillStyle = pt.positive ? '#18a058' : '#d93a3a'; g.fill();
    g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
    g.fillStyle = '#fff'; g.font = 'bold 11px system-ui'; g.fillText(pt.positive ? '+' : '−', a - 3.5, b + 4);
  }
}

export function polyBounds(poly, pad, w, h) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad);
  const x1 = Math.min(w, Math.max(...xs) + pad), y1 = Math.min(h, Math.max(...ys) + pad);
  return [x0, y0, Math.max(8, x1 - x0), Math.max(8, y1 - y0)];
}
