// Deterministic SVG helpers used by tool steps: sanitize, rasterize, annotate elements for segmentation,
// subset by element ids, nest/compose, recolor by depth.

const SVG_NS = 'http://www.w3.org/2000/svg';
const NON_RENDER = new Set(['defs', 'clippath', 'mask', 'pattern', 'marker', 'symbol', 'lineargradient', 'radialgradient', 'filter', 'style', 'title', 'desc', 'metadata']);
const DRAWABLE = new Set(['path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'text', 'image', 'use']);

let uid = 0;
export const newId = (p = 'id') => `${p}_${Date.now().toString(36)}_${(uid++).toString(36)}`;

export function parseSvg(svg: string): Document {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.nodeName.toLowerCase() !== 'svg') throw new Error('invalid SVG');
  return doc;
}
export const serialize = (doc: Document | Element) => new XMLSerializer().serializeToString(doc);

/** Client-side validation of generative output: remove scripts, handlers and external refs. */
export function sanitizeSvg(svg: string): string {
  const doc = parseSvg(svg);
  doc.querySelectorAll('script, foreignObject').forEach((n) => n.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of Array.from(el.attributes)) {
      if (/^on/i.test(a.name)) el.removeAttribute(a.name);
      if (/href$/i.test(a.name) && /^(https?:|javascript:)/i.test(a.value.trim())) el.removeAttribute(a.name);
    }
  });
  return serialize(doc);
}

export function svgToDataUrl(svg: string) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error('image failed to load'));
    img.src = src;
  });
}

/** Rasterize an SVG to a canvas of the given pixel size. */
export async function rasterizeSvg(svg: string, w: number, h: number): Promise<HTMLCanvasElement> {
  const img = await loadImage(svgToDataUrl(svg));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d')!.drawImage(img, 0, 0, w, h);
  return c;
}

/** Rename ids so several SVGs can be nested in one document without collisions. */
export function prefixIds(doc: Document, prefix: string) {
  const map = new Map<string, string>();
  doc.querySelectorAll('[id]').forEach((el) => {
    const n = `${prefix}${el.id}`;
    map.set(el.id, n);
    el.id = n;
  });
  if (!map.size) return;
  const fix = (v: string) =>
    v.replace(/url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/g, (m, id) => (map.has(id) ? `url(#${map.get(id)})` : m)).replace(/^#(.+)$/, (m, id) => (map.has(id) ? `#${map.get(id)}` : m));
  doc.querySelectorAll('*').forEach((el) => {
    for (const a of Array.from(el.attributes)) {
      const nv = fix(a.value);
      if (nv !== a.value) el.setAttribute(a.name, nv);
    }
    if (el.nodeName.toLowerCase() === 'style' && el.textContent) {
      let t = el.textContent;
      for (const [o, n] of map) t = t.split(`#${o}`).join(`#${n}`);
      el.textContent = t;
    }
  });
}

/** Return the svg as a nested <svg> element string placed at (x,y,w,h) in a parent pixel coordinate system. */
export function nestSvg(svg: string, x: number, y: number, w: number, h: number, prefix = newId('n') + '_'): string {
  const doc = parseSvg(svg);
  prefixIds(doc, prefix);
  const root = doc.documentElement;
  root.setAttribute('x', String(x));
  root.setAttribute('y', String(y));
  root.setAttribute('width', String(w));
  root.setAttribute('height', String(h));
  return serialize(root);
}

export function wrapSvg(w: number, h: number, inner: string, viewBox = `0 0 ${w} ${h}`) {
  return `<svg xmlns="${SVG_NS}" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="${viewBox}">${inner}</svg>`;
}

function isInsideNonRender(el: Element): boolean {
  let p: Element | null = el.parentElement;
  while (p) {
    if (NON_RENDER.has(p.nodeName.toLowerCase())) return true;
    p = p.parentElement;
  }
  return false;
}

export interface AnnotatedElement {
  id: string;
  tag: string;
  bbox: [number, number, number, number];
}

/**
 * Tag every drawable leaf element with data-seg="eN" and measure its bounding box in image pixels.
 * Used to give the segmentation (model_3) and depth (model_5) models element-level access to the image.
 */
export function annotateSvg(svg: string, w: number, h: number): { svg: string; elements: AnnotatedElement[] } {
  const doc = parseSvg(svg);
  let n = 0;
  doc.querySelectorAll('*').forEach((el) => {
    const tag = el.nodeName.toLowerCase();
    if (DRAWABLE.has(tag) && !isInsideNonRender(el)) el.setAttribute('data-seg', `e${n++}`);
  });
  const annotated = serialize(doc);
  // measure in a live, offscreen DOM
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-20000px;top:0;width:${w}px;height:${h}px;visibility:hidden;`;
  host.innerHTML = annotated;
  document.body.appendChild(host);
  const root = host.querySelector('svg')!;
  root.setAttribute('width', String(w));
  root.setAttribute('height', String(h));
  const rr = root.getBoundingClientRect();
  const elements: AnnotatedElement[] = [];
  root.querySelectorAll('[data-seg]').forEach((el) => {
    const r = el.getBoundingClientRect();
    elements.push({
      id: el.getAttribute('data-seg')!,
      tag: el.nodeName.toLowerCase(),
      bbox: [r.left - rr.left, r.top - rr.top, r.width, r.height],
    });
  });
  host.remove();
  return { svg: annotated, elements };
}

/** Keep only the annotated elements whose ids are in `keep`; everything else drawable is removed. */
export function subsetSvg(annotated: string, keep: Set<string>): string {
  const doc = parseSvg(annotated);
  doc.querySelectorAll('[data-seg]').forEach((el) => {
    if (!keep.has(el.getAttribute('data-seg')!)) el.setAttribute('display', 'none');
  });
  return serialize(doc);
}

/** Crop an SVG (of pixel size w×h) to a pixel rectangle. */
export function cropSvg(svg: string, w: number, h: number, [x, y, cw, ch]: number[]): string {
  return wrapSvg(Math.round(cw), Math.round(ch), nestSvg(svg, 0, 0, w, h), `${x} ${y} ${cw} ${ch}`);
}

/** depth_map: repaint each annotated element in grey by its estimated depth (near = white, far = black). */
export function depthRecolor(annotated: string, depths: Record<string, number>): string {
  const doc = parseSvg(annotated);
  doc.querySelectorAll('[data-seg]').forEach((el) => {
    const d = depths[el.getAttribute('data-seg')!] ?? 1;
    const g = Math.round(255 * (1 - d));
    const col = `rgb(${g},${g},${g})`;
    const style = el.getAttribute('style') ?? '';
    const fillNone = el.getAttribute('fill') === 'none' || /fill\s*:\s*none/.test(style);
    const strokeNone = !el.getAttribute('stroke') && !/stroke\s*:/.test(style);
    let s = style + ';filter:none;opacity:1;fill-opacity:1;stroke-opacity:1';
    if (!fillNone) s += `;fill:${col}`;
    if (!strokeNone) s += `;stroke:${col}`;
    el.setAttribute('style', s);
  });
  // drop gradients / filters effects that would tint the map
  return serialize(doc).replace(/filter="url\([^)]*\)"/g, '');
}
