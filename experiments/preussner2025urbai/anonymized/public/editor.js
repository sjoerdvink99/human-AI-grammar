// P7 [human modify]: direct manipulation of the final design (r14_n -> r14_n+1).
// The SVG has been sanitised on the server; it is parsed with DOMParser and only
// SVG-namespace nodes are imported, then shown inline so elements can be picked and moved.

const SVGNS = 'http://www.w3.org/2000/svg';
const PICKABLE = 'rect,circle,ellipse,path,polygon,polyline,line,text,image,g[id]';

export class SvgEditor {
  constructor(container, { onChange } = {}) {
    this.container = container;
    this.onChange = onChange || (() => {});
    this.selected = null;
    this.dirty = false;
    this.drag = null;
    container.addEventListener('pointerdown', e => this.pointerDown(e));
    window.addEventListener('pointermove', e => this.pointerMove(e));
    window.addEventListener('pointerup', () => this.pointerUp());
  }

  load(svgText) {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
    const root = doc.documentElement;
    this.container.innerHTML = '';
    if (root.nodeName !== 'svg' || doc.querySelector('parsererror')) {
      this.container.textContent = 'Could not parse this SVG.';
      this.svg = null;
      return;
    }
    root.querySelectorAll('script,foreignObject').forEach(n => n.remove());
    this.svg = document.importNode(root, true);
    this.svg.removeAttribute('width');
    this.svg.removeAttribute('height');
    this.container.appendChild(this.svg);
    this.selected = null;
    this.dirty = false;
    this.onChange();
  }

  pick(target) {
    if (!this.svg || target === this.svg) return null;
    let el = target.closest(PICKABLE);
    // prefer the outermost group with an id directly under the root, so whole motifs move together
    let g = el && el.parentElement;
    while (g && g !== this.svg) {
      if (g.tagName === 'g' && g.id && g.parentElement === this.svg) { el = g; break; }
      g = g.parentElement;
    }
    return el && this.svg.contains(el) ? el : null;
  }

  select(el) {
    if (this.selected) this.selected.classList.remove('sel');
    this.selected = el;
    if (el) el.classList.add('sel');
    this.onChange();
  }

  toSvgPoint(e) {
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    return pt.matrixTransform(this.svg.getScreenCTM().inverse());
  }

  pointerDown(e) {
    if (!this.svg) return;
    const el = this.pick(e.target);
    this.select(el);
    if (!el) return;
    e.preventDefault();
    const p = this.toSvgPoint(e);
    const t = (el.getAttribute('transform') || '').match(/^translate\(([-\d.]+)[ ,]+([-\d.]+)\)\s*(.*)$/);
    this.drag = { el, start: p, tx: t ? +t[1] : 0, ty: t ? +t[2] : 0, rest: t ? t[3] : (el.getAttribute('transform') || '') };
  }

  pointerMove(e) {
    if (!this.drag) return;
    const p = this.toSvgPoint(e);
    const dx = p.x - this.drag.start.x, dy = p.y - this.drag.start.y;
    if (Math.abs(dx) + Math.abs(dy) < 0.5) return;
    const tx = Math.round((this.drag.tx + dx) * 10) / 10, ty = Math.round((this.drag.ty + dy) * 10) / 10;
    this.drag.el.setAttribute('transform', `translate(${tx} ${ty})${this.drag.rest ? ' ' + this.drag.rest : ''}`);
    this.dirty = true;
    this.drag.moved = true;
  }

  pointerUp() {
    if (this.drag?.moved) this.onChange();
    this.drag = null;
  }

  fill() {
    const el = this.selected;
    if (!el) return '';
    return el.getAttribute('fill') || (el.querySelector && el.querySelector('[fill]')?.getAttribute('fill')) || '';
  }
  setFill(color) {
    if (!this.selected) return;
    this.selected.setAttribute('fill', color);
    if (this.selected.tagName === 'g') this.selected.querySelectorAll('[fill]').forEach(n => { if (n.getAttribute('fill') !== 'none') n.setAttribute('fill', color); });
    this.dirty = true; this.onChange();
  }
  text() { return this.selected?.tagName === 'text' ? this.selected.textContent : null; }
  setText(t) {
    if (this.selected?.tagName !== 'text') return;
    this.selected.textContent = t;
    this.dirty = true; this.onChange();
  }
  remove() {
    if (!this.selected) return;
    this.selected.remove();
    this.selected = null;
    this.dirty = true; this.onChange();
  }

  serialize() {
    if (!this.svg) return null;
    const clone = this.svg.cloneNode(true);
    clone.querySelectorAll('.sel').forEach(n => { n.classList.remove('sel'); if (!n.getAttribute('class')) n.removeAttribute('class'); });
    return new XMLSerializer().serializeToString(clone);
  }
}
