// tool_4: a dependency-free point-cloud + box renderer on a 2D canvas.
// compose(r4 scene cloud, r14 boxes, r6 labels) -> r15 scene view; focus(r17) -> r18 focused view.

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.points = []; this.colors = [];
    this.objects = [];          // [{label, color, box, cloud}]
    this.focused = null;        // label of r17
    this.yaw = 0.6; this.pitch = 0.45; this.dist = 3.2;
    this.target = [0, 0, 0];
    this.onPick = null;
    this._bind();
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  _bind() {
    let drag = null;
    this.canvas.addEventListener('mousedown', e => { drag = { x: e.clientX, y: e.clientY, moved: false }; });
    window.addEventListener('mouseup', e => {
      if (drag && !drag.moved && e.target === this.canvas) this._click(e);
      drag = null;
    });
    window.addEventListener('mousemove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
      drag.x = e.clientX; drag.y = e.clientY;
      this.yaw -= dx * 0.008;
      this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch + dy * 0.008));
      this.draw();
    });
    this.canvas.addEventListener('wheel', e => {
      e.preventDefault();
      this.dist *= Math.exp(e.deltaY * 0.001);
      this.draw();
    }, { passive: false });
  }

  setCloud(points, colors) {
    this.points = points; this.colors = colors;
    if (points.length) {
      const c = [0, 1, 2].map(i => median(points.map(p => p[i])));
      const r = points.map(p => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])).sort((a, b) => a - b);
      const dist = 2.6 * r[Math.floor(r.length * 0.9)];
      this.home = { target: c, dist };
      this.target = c; this.dist = dist;
    }
    this.draw();
  }

  // tool_4 compose
  setObjects(objects) { this.objects = objects; this.draw(); }

  // tool_4 modify: focus on the selected object (r17) -> r18
  focus(label) {
    this.focused = label;
    const o = this.objects.find(o => o.label === label);
    if (o && o.box) {
      this.target = o.box.center.slice();
      this.dist = Math.max(0.4, 3.0 * Math.max(...o.box.size));
    } else if (this.home) {
      this.target = this.home.target.slice(); this.dist = this.home.dist;
    }
    this.draw();
  }

  _camera() {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const eye = [this.target[0] + this.dist * cp * sy, this.target[1] + this.dist * sp, this.target[2] + this.dist * cp * cy];
    const f = norm(sub(this.target, eye));
    const r = norm(cross(f, [0, 1, 0]));
    const u = cross(r, f);
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const fl = 0.9 * Math.max(w, h);
    return { eye, f, r, u, w, h, fl };
  }

  _proj(cam, p) {
    const d = sub(p, cam.eye);
    const z = dot(d, cam.f);
    if (z < 0.02) return null;
    return [cam.w / 2 + cam.fl * dot(d, cam.r) / z, cam.h / 2 - cam.fl * dot(d, cam.u) / z, z];
  }

  _click(e) {
    if (!this.onPick) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    const cam = this._camera();
    let best = null, bestD = 30;
    for (const o of this.objects) {
      if (!o.box) continue;
      const p = this._proj(cam, o.box.center);
      if (!p) continue;
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < bestD) { best = o.label; bestD = d; }
    }
    this.onPick(best);
  }

  draw() {
    const c = this.canvas, ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#14171c'; ctx.fillRect(0, 0, w, h);
    const cam = this._camera();
    const dim = this.focused != null;
    const pr = [];
    for (let i = 0; i < this.points.length; i++) {
      const p = this._proj(cam, this.points[i]);
      if (p) pr.push([p[0], p[1], p[2], i]);
    }
    pr.sort((a, b) => b[2] - a[2]);
    ctx.globalAlpha = dim ? 0.25 : 0.9;
    for (const [x, y, z, i] of pr) {
      const col = this.colors[i];
      ctx.fillStyle = `rgb(${col[0] * 255 | 0},${col[1] * 255 | 0},${col[2] * 255 | 0})`;
      const s = Math.max(1.2, Math.min(4, 6 / z));
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    }
    // object clouds (r13) and boxes (r14)
    for (const o of this.objects) {
      const active = !dim || o.label === this.focused;
      ctx.globalAlpha = active ? 1 : 0.2;
      ctx.fillStyle = o.color;
      for (const q of o.cloud || []) {
        const p = this._proj(cam, q);
        if (p) ctx.fillRect(p[0] - 1, p[1] - 1, 2, 2);
      }
      if (!o.box) continue;
      const k = o.box.corners.map(q => this._proj(cam, q));
      ctx.strokeStyle = o.color; ctx.lineWidth = o.label === this.focused ? 3 : 1.6;
      ctx.beginPath();
      for (const [a, b] of EDGES) {
        if (!k[a] || !k[b]) continue;
        ctx.moveTo(k[a][0], k[a][1]); ctx.lineTo(k[b][0], k[b][1]);
      }
      ctx.stroke();
      const top = k.filter(Boolean).reduce((m, p) => (p[1] < m[1] ? p : m), [0, Infinity]);
      if (top[1] < Infinity) {
        ctx.font = '600 12px system-ui';
        const tw = ctx.measureText(o.label).width;
        ctx.fillStyle = o.color; ctx.fillRect(top[0] - 3, top[1] - 20, tw + 8, 17);
        ctx.fillStyle = '#000'; ctx.fillText(o.label, top[0] + 1, top[1] - 7);
      }
    }
    ctx.globalAlpha = 1;
    // axis gizmo
    const g = [[1, 0, 0, '#e55'], [0, 1, 0, '#5e5'], [0, 0, 1, '#58f']];
    for (const [x, y, z, col] of g) {
      const v = [x, y, z];
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath();
      ctx.moveTo(40, h - 40); ctx.lineTo(40 + 22 * dot(v, cam.r), h - 40 - 22 * dot(v, cam.u)); ctx.stroke();
    }
  }
}

// corner order from geometry.tool_3_extract: (sx, sy, sz) in {-1,1}^3, index = 4*sx' + 2*sy' + sz'
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); };
function median(a) { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; }
