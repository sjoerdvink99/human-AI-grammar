// Source image viewer: where the human selects object_region (lasso), color_region and texture_region (rectangles)
// directly on a source image.

export class SourceViewer {
  constructor(el, { onRegion }) {
    this.el = el;
    this.ctx = el.getContext('2d');
    this.mode = 'object'; // object | color | texture
    this.img = null;
    this.pixels = null;
    this.onRegion = onRegion;
    this.shape = null;
    this._bind();
  }

  load(imgEl) {
    const maxW = 520;
    const scale = Math.min(1, maxW / imgEl.naturalWidth, 420 / imgEl.naturalHeight);
    this.scale = scale;
    this.el.width = Math.round(imgEl.naturalWidth * scale);
    this.el.height = Math.round(imgEl.naturalHeight * scale);
    // work at display resolution: keeps extraction fast and objects at a canvas-friendly size
    this.img = imgEl;
    this.ctx.drawImage(imgEl, 0, 0, this.el.width, this.el.height);
    this.pixels = this.ctx.getImageData(0, 0, this.el.width, this.el.height); // throws if tainted
    this.shape = null;
    this.render();
  }

  render() {
    if (!this.img) return;
    const c = this.ctx;
    c.putImageData(this.pixels, 0, 0);
    const s = this.shape;
    if (!s) return;
    const color = { object: '#2f6fed', color: '#f59e0b', texture: '#10b981' }[s.mode];
    c.save();
    c.strokeStyle = color;
    c.lineWidth = 2;
    c.setLineDash([6, 4]);
    c.fillStyle = color + '33';
    if (s.mode === 'object') {
      c.beginPath();
      s.points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.closePath();
      c.fill();
      c.stroke();
    } else {
      c.fillRect(s.x, s.y, s.w, s.h);
      c.strokeRect(s.x, s.y, s.w, s.h);
    }
    c.restore();
  }

  _pos(e) {
    const r = this.el.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * this.el.width, ((e.clientY - r.top) / r.height) * this.el.height];
  }

  _bind() {
    let active = false;
    this.el.addEventListener('pointerdown', (e) => {
      if (!this.img) return;
      this.el.setPointerCapture(e.pointerId);
      active = true;
      const [x, y] = this._pos(e);
      this.shape = this.mode === 'object' ? { mode: 'object', points: [[x, y]] } : { mode: this.mode, x, y, w: 0, h: 0 };
      this.render();
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!active) return;
      const [x, y] = this._pos(e);
      const s = this.shape;
      if (s.mode === 'object') {
        const last = s.points[s.points.length - 1];
        if (Math.hypot(x - last[0], y - last[1]) > 2) s.points.push([x, y]);
      } else {
        s.w = x - s.x;
        s.h = y - s.y;
      }
      this.render();
    });
    const end = () => {
      if (!active) return;
      active = false;
      const s = this.shape;
      if (s.mode !== 'object') {
        if (s.w < 0) (s.x += s.w), (s.w = -s.w);
        if (s.h < 0) (s.y += s.h), (s.h = -s.h);
        if (s.w < 4 || s.h < 4) return this._reset();
      } else if (s.points.length < 3) return this._reset();
      this.render();
      this.onRegion(s, this.pixels);
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }

  _reset() {
    this.shape = null;
    this.render();
  }
}
