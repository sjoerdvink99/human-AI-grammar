// canvas (artifact visual): a layered document the human composes and modifies.
// Items are rendered in order: image items (cut-out objects, reused generated images) and strokes.

export const SIZE = 512;
let nextId = 1;

export function toCanvasEl(source, w = source.width, h = source.height) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (source.data) ctx.putImageData(new ImageData(new Uint8ClampedArray(source.data), source.width, source.height), 0, 0);
  else ctx.drawImage(source, 0, 0, w, h);
  return c;
}

export function imageDataOf(el) {
  const c = el.getContext ? el : toCanvasEl(el);
  return c.getContext('2d').getImageData(0, 0, c.width, c.height);
}

export const dataUrlOf = (imgLike) => toCanvasEl(imgLike).toDataURL('image/png');

export class CanvasEditor {
  constructor(el, { onChange } = {}) {
    this.el = el;
    this.ctx = el.getContext('2d');
    el.width = el.height = SIZE;
    this.items = [];
    this.regions = []; // generation_regions (selection spatial)
    this.selected = null;
    this.tool = 'brush';
    this.color = '#2b2b2b';
    this.texture = null; // HTMLCanvasElement
    this.size = 16;
    this.undoStack = [];
    this.onChange = onChange || (() => {});
    this._bind();
    this.render();
  }

  // ---- state ----
  snapshot() {
    return this.items.map((it) => ({ ...it, points: it.points ? it.points.map((p) => p.slice()) : undefined }));
  }
  pushUndo() {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 60) this.undoStack.shift();
  }
  undo() {
    if (!this.undoStack.length) return;
    this.items = this.undoStack.pop();
    this.selected = null;
    this.changed();
  }
  restore(items) {
    this.pushUndo();
    this.items = items.map((it) => ({ ...it }));
    this.selected = null;
    this.changed();
  }
  clear() {
    this.pushUndo();
    this.items = [];
    this.selected = null;
    this.changed();
  }
  changed() {
    this.render();
    this.onChange();
  }

  /** human compose (process 2): place an extracted object onto the canvas. */
  addObject(imgEl, at) {
    this.pushUndo();
    const scale = Math.min(1, (SIZE * 0.6) / Math.max(imgEl.width, imgEl.height));
    const w = imgEl.width * scale;
    const h = imgEl.height * scale;
    const item = { type: 'image', id: nextId++, img: imgEl, x: (at?.x ?? SIZE / 2) - w / 2, y: (at?.y ?? SIZE / 2) - h / 2, w, h, tint: null };
    this.items.push(item);
    this.selected = item;
    this.tool = 'move';
    this.changed();
    return item;
  }

  /** tool_1 translate (process 10): image_to_reuse -> a new canvas holding that image. */
  fromImage(imgEl) {
    this.pushUndo();
    this.items = [{ type: 'image', id: nextId++, img: imgEl, x: 0, y: 0, w: SIZE, h: SIZE, tint: null, locked: true }];
    this.selected = null;
    this.regions = [];
    this.changed();
  }

  /** human modify (process 3): recolour the selected object with the chosen colour. */
  tintSelected(color) {
    if (!this.selected || this.selected.type !== 'image') return false;
    this.pushUndo();
    this.selected.tint = color;
    this.selected._tinted = null;
    this.changed();
    return true;
  }
  deleteSelected() {
    if (!this.selected) return;
    this.pushUndo();
    this.items = this.items.filter((i) => i !== this.selected);
    this.selected = null;
    this.changed();
  }
  reorderSelected(delta) {
    const i = this.items.indexOf(this.selected);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.items.length) return;
    this.pushUndo();
    [this.items[i], this.items[j]] = [this.items[j], this.items[i]];
    this.changed();
  }
  clearRegions() {
    this.regions = [];
    this.render();
    this.onChange();
  }

  // ---- rendering ----
  _tinted(it) {
    if (!it.tint) return it.img;
    if (it._tinted && it._tintKey === it.tint) return it._tinted;
    const c = toCanvasEl(it.img);
    const x = c.getContext('2d');
    x.globalCompositeOperation = 'color';
    x.fillStyle = it.tint;
    x.fillRect(0, 0, c.width, c.height);
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(it.img, 0, 0);
    it._tinted = c;
    it._tintKey = it.tint;
    return c;
  }
  draw(ctx, overlay) {
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, SIZE, SIZE);
    for (const it of this.items) {
      if (it.type === 'image') ctx.drawImage(this._tinted(it), it.x, it.y, it.w, it.h);
      else this._drawStroke(ctx, it);
    }
    if (overlay) {
      if (this.selected && this.selected.type === 'image') {
        const s = this.selected;
        ctx.strokeStyle = '#2f6fed';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.strokeRect(s.x, s.y, s.w, s.h);
        ctx.setLineDash([]);
        ctx.fillStyle = '#2f6fed';
        ctx.fillRect(s.x + s.w - 6, s.y + s.h - 6, 12, 12);
      }
      for (const r of this.regions) {
        ctx.fillStyle = 'rgba(236, 72, 153, 0.18)';
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = '#ec4899';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }
  _drawStroke(ctx, s) {
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.lineWidth = s.size;
    ctx.strokeStyle = s.erase ? '#ffffff' : s.texture ? ctx.createPattern(s.texture, 'repeat') : s.color;
    ctx.beginPath();
    s.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (s.points.length === 1) ctx.lineTo(s.points[0][0] + 0.1, s.points[0][1]);
    ctx.stroke();
    ctx.restore();
  }
  render() {
    this.draw(this.ctx, true);
  }
  /** Flattened canvas without overlays, as an HTMLCanvasElement. */
  flatten() {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    this.draw(c.getContext('2d'), false);
    return c;
  }

  // ---- interaction ----
  _pos(e) {
    const r = this.el.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * SIZE, y: ((e.clientY - r.top) / r.height) * SIZE };
  }
  _hit(p) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (it.type === 'image' && !it.locked && p.x >= it.x && p.x <= it.x + it.w && p.y >= it.y && p.y <= it.y + it.h) return it;
    }
    return null;
  }
  _bind() {
    let drag = null;
    this.el.addEventListener('pointerdown', (e) => {
      this.el.setPointerCapture(e.pointerId);
      const p = this._pos(e);
      if (this.tool === 'move') {
        const s = this.selected;
        if (s && Math.abs(p.x - (s.x + s.w)) < 10 && Math.abs(p.y - (s.y + s.h)) < 10) {
          this.pushUndo();
          drag = { kind: 'scale', item: s, ratio: s.h / s.w };
        } else {
          const hit = this._hit(p);
          this.selected = hit;
          if (hit) {
            this.pushUndo();
            drag = { kind: 'move', item: hit, dx: p.x - hit.x, dy: p.y - hit.y };
          }
          this.render();
          this.onChange();
        }
      } else if (this.tool === 'region') {
        drag = { kind: 'region', region: { x: p.x, y: p.y, w: 0, h: 0 } };
        this.regions.push(drag.region);
      } else {
        if (this.tool === 'texture' && !this.texture) return;
        this.pushUndo();
        const stroke = {
          type: 'stroke',
          id: nextId++,
          points: [[p.x, p.y]],
          size: this.size,
          color: this.color,
          texture: this.tool === 'texture' ? this.texture : null,
          erase: this.tool === 'eraser',
        };
        this.items.push(stroke);
        drag = { kind: 'stroke', stroke };
        this.render();
      }
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const p = this._pos(e);
      if (drag.kind === 'move') {
        drag.item.x = p.x - drag.dx;
        drag.item.y = p.y - drag.dy;
      } else if (drag.kind === 'scale') {
        const w = Math.max(12, p.x - drag.item.x);
        drag.item.w = w;
        drag.item.h = w * drag.ratio;
      } else if (drag.kind === 'region') {
        drag.region.w = p.x - drag.region.x;
        drag.region.h = p.y - drag.region.y;
      } else drag.stroke.points.push([p.x, p.y]);
      this.render();
    });
    const end = () => {
      if (!drag) return;
      if (drag.kind === 'region') {
        const r = drag.region;
        if (r.w < 0) (r.x += r.w), (r.w = -r.w);
        if (r.h < 0) (r.y += r.h), (r.h = -r.h);
        if (r.w < 4 || r.h < 4) this.regions.pop();
      }
      drag = null;
      this.changed();
    };
    this.el.addEventListener('pointerup', end);
    this.el.addEventListener('pointercancel', end);
  }
}
