// Node-link view of the canvas. Vertical (internal) links leave a block's bottom handle,
// horizontal (temporal) links leave its right handle.
import { moveBlock, addLink, linkProblem } from './canvasModel.js';

const SVGNS = 'http://www.w3.org/2000/svg';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class CanvasView {
  constructor({ root, getCanvas, getSelection, onSelect, onChange, onLayout, onError }) {
    Object.assign(this, { root, getCanvas, getSelection, onSelect, onChange, onLayout, onError });
    this.viewport = root.querySelector('#viewport');
    this.svg = root.querySelector('#links');
    this.blocksEl = root.querySelector('#blocks');
    this.pan = { x: 0, y: 0 };
    this.drag = null;
    this.installDefs();
    root.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    window.addEventListener('pointermove', (e) => this.onPointerMove(e));
    window.addEventListener('pointerup', (e) => this.onPointerUp(e));
  }

  installDefs() {
    this.svg.innerHTML = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#e0742a"/></marker></defs><g id="link-layer"></g><path id="draft" class="draft" d="" />`;
    this.linkLayer = this.svg.querySelector('#link-layer');
    this.draftPath = this.svg.querySelector('#draft');
  }

  /** Centre of the visible area in canvas coordinates (for placing new blocks). */
  visibleCenter() {
    const r = this.root.getBoundingClientRect();
    return { x: r.width / 2 - this.pan.x - 105, y: r.height / 2 - this.pan.y - 50 };
  }

  render() {
    const canvas = this.getCanvas();
    const sel = this.getSelection();
    this.viewport.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px)`;
    this.blocksEl.innerHTML = canvas.blocks.map((b) => `
      <div class="block ${b.kind} ${sel?.type === 'block' && sel.id === b.id ? 'selected' : ''}" data-id="${b.id}" style="left:${b.x}px;top:${b.y}px">
        <div class="kind">${b.kind === 'world' ? 'Worldbuilding' : 'Storyline'}</div>
        <div class="title">${esc(b.title) || '<span class="muted">Untitled</span>'}</div>
        <div class="text">${esc(b.text)}</div>
        ${b.tags?.length ? `<div class="tags">${b.tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>` : ''}
        <span class="handle internal" data-handle="internal" title="Drag to link for internal consistency"></span>
        ${b.kind === 'story' ? '<span class="handle temporal" data-handle="temporal" title="Drag to the next event for temporal consistency"></span>' : ''}
      </div>`).join('');
    this.renderLinks();
  }

  geometry(id) {
    const el = this.blocksEl.querySelector(`[data-id="${id}"]`);
    const b = this.getCanvas().blocks.find((x) => x.id === id);
    return { x: b.x, y: b.y, w: el?.offsetWidth || 210, h: el?.offsetHeight || 90 };
  }

  linkPath(l) {
    const a = this.geometry(l.from);
    const b = this.geometry(l.to);
    if (l.type === 'temporal') {
      const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x - 2, y2 = b.y + b.h / 2;
      const dx = Math.max(40, Math.abs(x2 - x1) / 2);
      return { d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, mid: [(x1 + x2) / 2, (y1 + y2) / 2 - 6] };
    }
    // internal: from the upper block's bottom to the lower block's top
    const [up, down] = a.y <= b.y ? [a, b] : [b, a];
    if (down.y < up.y + up.h) {
      // blocks side by side (e.g. two worldbuilding blocks in a row): connect their facing edges
      const [l, r] = a.x <= b.x ? [a, b] : [b, a];
      const x1 = l.x + l.w, y1 = l.y + l.h * 0.7, x2 = r.x, y2 = r.y + r.h * 0.7;
      const dx = Math.max(30, Math.abs(x2 - x1) / 2);
      return { d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, mid: [(x1 + x2) / 2, (y1 + y2) / 2 - 6] };
    }
    const x1 = up.x + up.w / 2, y1 = up.y + up.h, x2 = down.x + down.w / 2, y2 = down.y;
    const dy = Math.max(30, Math.abs(y2 - y1) / 2);
    // label at t = 0.7 (near the lower block) so labels of links converging on one block do not overlap
    const t = 0.7, u = 1 - t;
    const px = u ** 3 * x1 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x2;
    const py = u ** 3 * y1 + 3 * u * u * t * (y1 + dy) + 3 * u * t * t * (y2 - dy) + t ** 3 * y2;
    const anchor = Math.abs(x1 - x2) < 20 ? 'middle' : x1 < x2 ? 'end' : 'start';
    return { d: `M${x1},${y1} C${x1},${y1 + dy} ${x2},${y2 - dy} ${x2},${y2}`, mid: [px + (anchor === 'end' ? -4 : anchor === 'start' ? 4 : 0), py], anchor };
  }

  renderLinks() {
    const canvas = this.getCanvas();
    const sel = this.getSelection();
    this.linkLayer.innerHTML = canvas.links.map((l) => {
      const { d, mid, anchor = 'middle' } = this.linkPath(l);
      const selected = sel?.type === 'link' && sel.id === l.id ? 'selected' : '';
      return `<path class="${l.type} ${selected}" d="${d}" ${l.type === 'temporal' ? 'marker-end="url(#arrow)"' : ''}/>
        <path class="hit" data-link="${l.id}" d="${d}"/>
        ${l.tag ? `<text x="${mid[0]}" y="${mid[1]}" text-anchor="${anchor}">${esc(l.tag)}</text>` : ''}`;
    }).join('');
  }

  toCanvas(e) {
    const r = this.root.getBoundingClientRect();
    return { x: e.clientX - r.left - this.pan.x, y: e.clientY - r.top - this.pan.y };
  }

  onPointerDown(e) {
    if (e.button !== 0) return;
    const handle = e.target.closest('.handle');
    const blockEl = e.target.closest('.block');
    const linkEl = e.target.closest('[data-link]');
    if (handle && blockEl) {
      e.preventDefault();
      this.drag = { mode: 'link', from: blockEl.dataset.id, type: handle.dataset.handle };
      return;
    }
    if (blockEl) {
      e.preventDefault();
      const b = this.getCanvas().blocks.find((x) => x.id === blockEl.dataset.id);
      const p = this.toCanvas(e);
      this.drag = { mode: 'move', id: b.id, dx: p.x - b.x, dy: p.y - b.y, moved: false };
      this.onSelect({ type: 'block', id: b.id });
      return;
    }
    if (linkEl) {
      this.onSelect({ type: 'link', id: linkEl.dataset.link });
      return;
    }
    this.drag = { mode: 'pan', sx: e.clientX - this.pan.x, sy: e.clientY - this.pan.y, moved: false };
    this.root.classList.add('panning');
  }

  onPointerMove(e) {
    const d = this.drag;
    if (!d) return;
    if (d.mode === 'move') {
      const p = this.toCanvas(e);
      moveBlock(this.getCanvas(), d.id, Math.max(0, p.x - d.dx), Math.max(0, p.y - d.dy));
      d.moved = true;
      const el = this.blocksEl.querySelector(`[data-id="${d.id}"]`);
      const b = this.getCanvas().blocks.find((x) => x.id === d.id);
      el.style.left = `${b.x}px`; el.style.top = `${b.y}px`;
      this.renderLinks();
    } else if (d.mode === 'pan') {
      this.pan = { x: e.clientX - d.sx, y: e.clientY - d.sy };
      d.moved = true;
      this.viewport.style.transform = `translate(${this.pan.x}px, ${this.pan.y}px)`;
    } else if (d.mode === 'link') {
      const a = this.geometry(d.from);
      const p = this.toCanvas(e);
      const [x1, y1] = d.type === 'temporal' ? [a.x + a.w, a.y + a.h / 2] : [a.x + a.w / 2, a.y + a.h];
      this.draftPath.setAttribute('d', `M${x1},${y1} L${p.x},${p.y}`);
      this.blocksEl.querySelectorAll('.link-target').forEach((x) => x.classList.remove('link-target'));
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.block');
      if (over && !linkProblem(this.getCanvas(), d.from, over.dataset.id, d.type)) over.classList.add('link-target');
    }
  }

  onPointerUp(e) {
    const d = this.drag;
    this.drag = null;
    this.root.classList.remove('panning');
    if (!d) return;
    if (d.mode === 'move' && d.moved) this.onLayout();
    if (d.mode === 'pan' && !d.moved) this.onSelect(null);
    if (d.mode === 'link') {
      this.draftPath.setAttribute('d', '');
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest('.block');
      if (over && over.dataset.id !== d.from) {
        try {
          const link = addLink(this.getCanvas(), d.from, over.dataset.id, d.type);
          this.onChange();
          this.onSelect({ type: 'link', id: link.id });
        } catch (err) { this.onError(err.message); }
      }
      this.render();
    }
  }
}
