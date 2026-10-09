// canvas_1 / filtered_canvas_1 / highlighted_canvas_1 / similarity_canvas_1: scatterplot of a projection,
// with lasso (canvas_selection_1), hover and click.
const PAD = 24;
const PALETTE = ['#4e79a7', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#ff9da7', '#9c755f'];

export class Scatter {
  constructor(canvas, tooltip, { onLasso, onClick, onShiftClick }) {
    Object.assign(this, { canvas, tooltip, onLasso, onClick, onShiftClick });
    this.ctx = canvas.getContext('2d');
    this.papers = []; this.xy = p => p.specterXY; this.view = {};
    this.lasso = null;
    new ResizeObserver(() => this.draw()).observe(canvas);
    this.#bind();
  }

  set(papers, xyOf, view) { this.papers = papers; this.xy = xyOf; this.view = view; this.draw(); }

  toScreen([x, y]) {
    const w = this.canvas.clientWidth - 2 * PAD, h = this.canvas.clientHeight - 2 * PAD;
    return [PAD + x * w, PAD + (1 - y) * h];
  }
  toData([sx, sy]) {
    const w = this.canvas.clientWidth - 2 * PAD, h = this.canvas.clientHeight - 2 * PAD;
    return [(sx - PAD) / w, 1 - (sy - PAD) / h];
  }

  colorOf(p) {
    const v = this.view;
    if (v.colorBy === 'year') {
      const t = (p.year - v.yearRange[0]) / Math.max(1, v.yearRange[1] - v.yearRange[0]);
      return `hsl(${220 - t * 190}, 65%, ${55 - t * 10}%)`;
    }
    return PALETTE[v.venues.indexOf(p.venue) % PALETTE.length];
  }

  draw() {
    const c = this.canvas, dpr = window.devicePixelRatio || 1;
    c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
    const ctx = this.ctx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, c.clientWidth, c.clientHeight);
    const { visible, selected, seeds, similar } = this.view;
    const layers = [[], [], [], [], []]; // hidden, normal, selected, similar, seed
    for (const p of this.papers) {
      if (seeds?.has(p.id)) layers[4].push(p);
      else if (similar?.has(p.id)) layers[3].push(p);
      else if (selected?.size && selected.has(p.id)) layers[2].push(p);
      else if (visible && !visible.has(p.id)) layers[0].push(p);
      else layers[1].push(p);
    }
    const dim = (selected?.size || similar?.size) ? 0.35 : 0.85;
    const dot = (p, r, fill, alpha, stroke) => {
      const [x, y] = this.toScreen(this.xy(p));
      ctx.globalAlpha = alpha; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill; ctx.fill();
      if (stroke) { ctx.globalAlpha = 1; ctx.lineWidth = 1.5; ctx.strokeStyle = stroke; ctx.stroke(); }
    };
    layers[0].forEach(p => dot(p, 3, '#c8c8c8', 0.4));
    layers[1].forEach(p => dot(p, 4.5, this.colorOf(p), dim));
    layers[2].forEach(p => dot(p, 5.5, this.colorOf(p), 1, '#111'));
    layers[3].forEach(p => dot(p, 4 + 5 * Math.max(0, similar.get(p.id)), '#f59e0b', 0.9, '#92400e'));
    layers[4].forEach(p => dot(p, 8, '#dc2626', 1, '#fff'));
    if (this.focus) dot(this.focus, 9, 'transparent', 1, '#2563eb');
    ctx.globalAlpha = 1;
    if (this.lasso?.length > 1) {
      ctx.beginPath(); ctx.setLineDash([4, 3]); ctx.strokeStyle = '#333';
      this.lasso.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(37,99,235,.06)'; ctx.fill();
    }
  }

  nearest(sx, sy) {
    let best = null, bd = 64;
    for (const p of this.papers) {
      const [x, y] = this.toScreen(this.xy(p));
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  #bind() {
    const pos = e => { const r = this.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let down = null;
    this.canvas.addEventListener('mousedown', e => { down = pos(e); this.lasso = [down]; });
    this.canvas.addEventListener('mousemove', e => {
      const [x, y] = pos(e);
      if (down) { this.lasso.push([x, y]); this.draw(); return; }
      const p = this.nearest(x, y);
      if (p) {
        this.tooltip.hidden = false;
        this.tooltip.style.left = `${x + 12}px`; this.tooltip.style.top = `${y + 12}px`;
        this.tooltip.innerHTML = `<b>${esc(p.title)}</b><br>${esc(p.authors.slice(0, 3).join(', '))}${p.authors.length > 3 ? ' et al.' : ''} · ${p.venue} ${p.year}`;
      } else this.tooltip.hidden = true;
    });
    this.canvas.addEventListener('mouseleave', () => (this.tooltip.hidden = true));
    window.addEventListener('mouseup', e => {
      if (!down) return;
      const path = this.lasso; down = null; this.lasso = null;
      const moved = path.length > 4;
      if (moved) this.onLasso(path.map(pt => this.toData(pt)));          // human select -> canvas_selection_1
      else {
        const [x, y] = path[0]; const p = this.nearest(x, y);
        if (p) (e.shiftKey ? this.onShiftClick : this.onClick)(p);
      }
      this.draw();
    });
  }
}

export const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export { PALETTE };
