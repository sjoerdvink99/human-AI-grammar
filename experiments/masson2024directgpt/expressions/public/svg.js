// Browser-side drawing tools: P6 [tool modify] sanitizeSvg and [tool translate] renderSvg,
// plus geometry helpers for shape (spatial) and location selection.

const SVG_NS = 'http://www.w3.org/2000/svg';
const DRAWABLE = ['path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'use', 'image'];
const FORBIDDEN = ['script', 'foreignObject', 'iframe', 'object', 'embed', 'audio', 'video'];

/**
 * P6 [tool modify] svg_1 -> svg_2 (also applied to later model outputs as validation):
 * parse, strip active content, ensure a viewBox, and give each drawable a data-shape-id.
 */
export function sanitizeSvg(raw) {
  const doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
  if (doc.querySelector('parsererror')) throw new Error('The model returned SVG that does not parse');
  const root = doc.documentElement;
  if (root.localName !== 'svg') throw new Error('Root element is not <svg>');

  for (const tag of FORBIDDEN) root.querySelectorAll(tag).forEach((n) => n.remove());
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on')) el.removeAttribute(attr.name);
      else if ((name === 'href' || name === 'xlink:href') && !val.startsWith('#') && !val.startsWith('data:image/')) el.removeAttribute(attr.name);
      else if (val.includes('javascript:')) el.removeAttribute(attr.name);
    }
  }

  if (!root.getAttribute('viewBox')) {
    const w = parseFloat(root.getAttribute('width')) || 800;
    const h = parseFloat(root.getAttribute('height')) || 600;
    root.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }
  root.removeAttribute('width');
  root.removeAttribute('height');

  const used = new Set();
  root.querySelectorAll('[data-shape-id]').forEach((el) => used.add(el.getAttribute('data-shape-id')));
  const counts = {};
  for (const el of root.querySelectorAll(DRAWABLE.join(','))) {
    if (el.closest('defs, clipPath, mask, pattern, marker, symbol')) continue;
    let id = el.getAttribute('data-shape-id');
    if (id) continue;
    const base = (el.getAttribute('id') || el.localName).replace(/[^\w-]/g, '_');
    id = base;
    while (used.has(id)) id = `${base}-${(counts[base] = (counts[base] || 1) + 1)}`;
    used.add(id);
    el.setAttribute('data-shape-id', id);
  }
  return new XMLSerializer().serializeToString(root);
}

/** [tool translate] svg_n -> drawing_n: render the (sanitized) SVG into the canvas. */
export function renderSvg(svg, container) {
  container.innerHTML = svg;
  const el = container.querySelector('svg');
  if (el) {
    el.setAttribute('width', '100%');
    el.setAttribute('height', '100%');
    el.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  }
  return el;
}

/** Bounding box of an element in root SVG user coordinates. */
export function shapeBBox(root, el) {
  const b = el.getBBox();
  const m = root.getScreenCTM().inverse().multiply(el.getScreenCTM());
  const pts = [
    [b.x, b.y],
    [b.x + b.width, b.y],
    [b.x, b.y + b.height],
    [b.x + b.width, b.y + b.height],
  ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Convert a mouse event into root SVG user coordinates. */
export function eventToSvgPoint(root, evt) {
  const p = new DOMPoint(evt.clientX, evt.clientY).matrixTransform(root.getScreenCTM().inverse());
  return { x: p.x, y: p.y };
}

/** Draw selection outlines and location markers on an overlay layer (not part of svg_n). */
export function drawOverlay(root, { shapes = [], locations = [] }) {
  root.querySelector('#__overlay')?.remove();
  const g = document.createElementNS(SVG_NS, 'g');
  g.setAttribute('id', '__overlay');
  g.setAttribute('pointer-events', 'none');
  const vb = root.viewBox.baseVal;
  const unit = Math.max(vb.width, vb.height) / 160;
  for (const s of shapes) {
    const r = document.createElementNS(SVG_NS, 'rect');
    const pad = unit * 0.8;
    Object.entries({ x: s.bbox.x - pad, y: s.bbox.y - pad, width: s.bbox.width + 2 * pad, height: s.bbox.height + 2 * pad }).forEach(([k, v]) => r.setAttribute(k, v));
    r.setAttribute('class', 'ov-shape');
    r.setAttribute('stroke-width', unit * 0.5);
    r.setAttribute('stroke-dasharray', `${unit * 1.5} ${unit}`);
    g.appendChild(r);
  }
  locations.forEach((p, i) => {
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', p.x);
    c.setAttribute('cy', p.y);
    c.setAttribute('r', unit * 2.2);
    c.setAttribute('class', 'ov-loc');
    c.setAttribute('stroke-width', unit * 0.5);
    g.appendChild(c);
    const t = document.createElementNS(SVG_NS, 'text');
    t.setAttribute('x', p.x);
    t.setAttribute('y', p.y + unit * 0.9);
    t.setAttribute('font-size', unit * 2.6);
    t.setAttribute('class', 'ov-loc-label');
    t.textContent = i + 1;
    g.appendChild(t);
  });
  root.appendChild(g);
}

/** Minimal syntax highlighting for the SVG source view (formal medium). */
export function highlightSvg(src) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc(src.replace(/></g, '>\n<')).replace(
    /(&lt;\/?)([\w:-]+)([\s\S]*?)(\/?&gt;)/g,
    (_, open, tag, attrs, close) =>
      `<span class="hl-p">${open}</span><span class="hl-tag">${tag}</span>` +
      attrs.replace(/([\w:-]+)=("[^"]*")/g, '<span class="hl-attr">$1</span>=<span class="hl-val">$2</span>') +
      `<span class="hl-p">${close}</span>`,
  );
}
