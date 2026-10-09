// Deterministic SVG handling (tool code): validation and sanitising of generative SVG output,
// splitting into top-level elements, building layers, and clipping region patches.
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';

const SVG_NS = 'http://www.w3.org/2000/svg';
const FORBIDDEN = new Set(['script', 'foreignObject', 'iframe', 'object', 'embed', 'audio', 'video', 'animate', 'set', 'animateMotion', 'animateTransform']);
const NON_VISUAL = new Set(['defs', 'title', 'desc', 'metadata', 'style']);

function parse(svgText) {
  const errors = [];
  const doc = new DOMParser({
    errorHandler: { warning() {}, error: (e) => errors.push(e), fatalError: (e) => errors.push(e) },
  }).parseFromString(svgText, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName !== 'svg' || errors.length) {
    throw new Error(`invalid SVG${errors.length ? ': ' + String(errors[0]).slice(0, 200) : ''}`);
  }
  return { doc, root };
}

function elementChildren(node) {
  const out = [];
  for (let c = node.firstChild; c; c = c.nextSibling) if (c.nodeType === 1) out.push(c);
  return out;
}

function scrub(node) {
  for (const child of elementChildren(node)) {
    if (FORBIDDEN.has(child.nodeName)) { node.removeChild(child); continue; }
    scrub(child);
  }
  if (node.attributes) {
    const remove = [];
    for (let i = 0; i < node.attributes.length; i++) {
      const a = node.attributes[i];
      const name = a.name.toLowerCase();
      const value = String(a.value || '');
      if (name.startsWith('on')) remove.push(a.name);
      if ((name === 'href' || name === 'xlink:href') && !(value.startsWith('#') || value.startsWith('data:image/'))) remove.push(a.name);
      if (/url\(\s*(?!['"]?#)/i.test(value)) remove.push(a.name);
    }
    remove.forEach((n) => node.removeAttribute(n));
  }
}

/** Pull the first <svg>…</svg> out of model text. */
export function extractSvgText(text) {
  const m = String(text).match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('model output contains no <svg> element');
  return m[0];
}

/** Validate and normalise generated SVG to a fixed canvas. Throws when the output is not usable SVG. */
export function sanitizeSvg(svgText, canvas) {
  const { root } = parse(extractSvgText(svgText));
  scrub(root);
  root.setAttribute('xmlns', SVG_NS);
  if (canvas) {
    root.setAttribute('viewBox', `0 0 ${canvas.width} ${canvas.height}`);
    root.setAttribute('width', String(canvas.width));
    root.setAttribute('height', String(canvas.height));
  }
  const visible = elementChildren(root).filter((c) => !NON_VISUAL.has(c.nodeName));
  if (!visible.length) throw new Error('SVG has no visible elements');
  return new XMLSerializer().serializeToString(root);
}

/** Split a scene SVG into defs and top-level visual elements, with short summaries for the segmentation model. */
export function splitElements(svgText) {
  const { root } = parse(svgText);
  const ser = new XMLSerializer();
  let defs = '';
  const elements = [];
  for (const child of elementChildren(root)) {
    if (NON_VISUAL.has(child.nodeName)) {
      if (child.nodeName === 'defs' || child.nodeName === 'style') defs += ser.serializeToString(child);
      continue;
    }
    const attrs = {};
    for (let i = 0; i < child.attributes.length; i++) {
      const a = child.attributes[i];
      attrs[a.name] = String(a.value).slice(0, 80);
    }
    elements.push({
      index: elements.length,
      markup: ser.serializeToString(child),
      summary: { tag: child.nodeName, attrs, children: elementChildren(child).length },
    });
  }
  return { defs, elements };
}

/** Build layers from a partition of element indices. Elements not assigned by the model go to a background layer. */
export function buildLayers(svgText, assignment) {
  const { defs, elements } = splitElements(svgText);
  const seen = new Set();
  const layers = [];
  for (const layer of assignment) {
    const idx = (layer.elements || []).filter((i) => Number.isInteger(i) && i >= 0 && i < elements.length && !seen.has(i));
    idx.forEach((i) => seen.add(i));
    if (!idx.length) continue;
    idx.sort((a, b) => a - b);
    layers.push({
      name: String(layer.name || 'layer').slice(0, 40),
      depth: layer.depth === 'foreground' ? 'foreground' : 'background',
      elements: idx,
      body: idx.map((i) => elements[i].markup).join(''),
      defs,
    });
  }
  const missing = elements.filter((e) => !seen.has(e.index)).map((e) => e.index);
  if (missing.length) {
    layers.unshift({ name: 'unassigned', depth: 'background', elements: missing, body: missing.map((i) => elements[i].markup).join(''), defs });
  }
  // Painter's order: background layers keep scene order, then foreground layers in scene order.
  const order = (l) => Math.min(...l.elements);
  return [
    ...layers.filter((l) => l.depth === 'background').sort((a, b) => order(a) - order(b)),
    ...layers.filter((l) => l.depth === 'foreground').sort((a, b) => order(a) - order(b)),
  ];
}

/** Apply a region patch: the model's fragment is clipped to the selected rectangle so nothing outside it changes. */
export function applyRegionPatch(svgText, patchSvgText, region, canvas) {
  const patch = parse(extractSvgText(patchSvgText)).root;
  scrub(patch);
  const { root, doc } = parse(svgText);
  const id = `region-${Date.now().toString(36)}`;
  let defs = elementChildren(root).find((c) => c.nodeName === 'defs');
  if (!defs) { defs = doc.createElementNS(SVG_NS, 'defs'); root.insertBefore(defs, root.firstChild); }
  // patch defs go into the scene defs
  for (const c of elementChildren(patch)) if (c.nodeName === 'defs') for (const d of elementChildren(c)) defs.appendChild(d.cloneNode(true));
  const clip = doc.createElementNS(SVG_NS, 'clipPath');
  clip.setAttribute('id', id);
  const rect = doc.createElementNS(SVG_NS, 'rect');
  const r = clampRect(region, canvas);
  for (const [k, v] of Object.entries(r)) rect.setAttribute(k === 'w' ? 'width' : k === 'h' ? 'height' : k, String(v));
  clip.appendChild(rect);
  defs.appendChild(clip);
  const g = doc.createElementNS(SVG_NS, 'g');
  g.setAttribute('clip-path', `url(#${id})`);
  g.setAttribute('data-region', `${r.x},${r.y},${r.w},${r.h}`);
  for (const c of elementChildren(patch)) if (!NON_VISUAL.has(c.nodeName)) g.appendChild(c.cloneNode(true));
  if (!elementChildren(g).length) throw new Error('region patch has no visible elements');
  root.appendChild(g);
  return new XMLSerializer().serializeToString(root);
}

export function clampRect(r, canvas) {
  const x = Math.max(0, Math.min(canvas.width, Math.round(r.x)));
  const y = Math.max(0, Math.min(canvas.height, Math.round(r.y)));
  const w = Math.max(1, Math.min(canvas.width - x, Math.round(r.w)));
  const h = Math.max(1, Math.min(canvas.height - y, Math.round(r.h)));
  return { x, y, w, h };
}
