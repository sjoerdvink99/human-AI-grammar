// DOM-based SVG tools (browser only): normalisation of generated images, element subsets
// (cut-outs, textures, layers, foreground) and geometric measurement of elements.
import type { Rect } from '../../shared/types';
import { sanitizeSvg, unionRect } from '../../shared/svg';

const RENDERING = new Set(['g', 'path', 'rect', 'circle', 'ellipse', 'polygon', 'polyline', 'line', 'text', 'svg', 'use', 'image']);
const NON_RENDERING = new Set(['defs', 'clippath', 'lineargradient', 'radialgradient', 'pattern', 'mask', 'filter', 'style', 'symbol', 'marker', 'title', 'desc', 'metadata']);

function parse(svg: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement as unknown as SVGSVGElement;
  const perr = doc.getElementsByTagName('parsererror')[0];
  if (perr || root.nodeName.toLowerCase() !== 'svg') {
    console.warn('SVG parse error', perr?.textContent, svg.slice(0, 2000));
    throw new Error(`image is not valid SVG${perr?.textContent ? `: ${perr.textContent.slice(0, 160)}` : ''}`);
  }
  return root;
}
const serialize = (el: Element) => new XMLSerializer().serializeToString(el);

export function viewBoxRect(svg: string | SVGSVGElement): Rect {
  const root = typeof svg === 'string' ? parse(svg) : svg;
  const vb = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite)) return { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
  return { x: 0, y: 0, w: parseFloat(root.getAttribute('width') ?? '512') || 512, h: parseFloat(root.getAttribute('height') ?? '512') || 512 };
}

/** Ensure viewBox/size and a unique id + data-label on every rendering element. */
export function normalizeSvg(svg: string): string {
  const root = parse(sanitizeSvg(svg));
  const vb = viewBoxRect(root);
  root.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
  root.setAttribute('width', String(vb.w));
  root.setAttribute('height', String(vb.h));
  const seen = new Set<string>();
  let n = 0;
  const walk = (el: Element) => {
    for (const child of Array.from(el.children)) {
      const tag = child.localName.toLowerCase();
      if (NON_RENDERING.has(tag)) continue;
      if (RENDERING.has(tag)) {
        let id = child.getAttribute('id');
        if (!id || seen.has(id)) {
          do id = `e${++n}`;
          while (seen.has(id));
          child.setAttribute('id', id);
        }
        seen.add(id);
        if (!child.getAttribute('data-label')) child.setAttribute('data-label', tag === 'g' ? 'group' : tag);
      }
      walk(child);
    }
  };
  // ids of defs must stay unique too
  root.querySelectorAll('[id]').forEach((e) => {
    if (NON_RENDERING.has(e.localName.toLowerCase())) seen.add(e.getAttribute('id')!);
  });
  walk(root);
  return serialize(root);
}

/** Elements that make useful units for depth layering (descends through single wrapper groups). */
export function layerCandidates(svg: string, max = 40): string[] {
  let el: Element = parse(svg);
  for (;;) {
    const kids = Array.from(el.children).filter((c) => RENDERING.has(c.localName.toLowerCase()));
    if (kids.length === 1 && ['g', 'svg'].includes(kids[0].localName) && kids[0].children.length > 1) {
      el = kids[0];
      continue;
    }
    if (kids.length <= 2 && kids.some((k) => ['g', 'svg'].includes(k.localName) && k.children.length > 3)) {
      // e.g. expanded image: surroundings group + original: take children of both
      const flat = kids.flatMap((k) => (['g', 'svg'].includes(k.localName) ? Array.from(k.children).filter((c) => RENDERING.has(c.localName)) : [k]));
      return flat.map((k) => k.getAttribute('id')!).filter(Boolean).slice(0, max);
    }
    return kids.map((k) => k.getAttribute('id')!).filter(Boolean).slice(0, max);
  }
}

/**
 * Keep only the elements whose id is in `keep` (with their ancestors as containers and all defs),
 * optionally cropping the viewBox. Used for cut-outs (r28), textures (r1_5, r1_6), foreground (r33)
 * and depth layers (r38).
 */
export function subsetSvg(svg: string, keep: Iterable<string>, crop?: Rect): string {
  const root = parse(svg);
  const ids = new Set(keep);
  const prune = (el: Element): boolean => {
    let any = false;
    for (const child of Array.from(el.children)) {
      const tag = child.localName.toLowerCase();
      if (NON_RENDERING.has(tag)) continue;
      if (ids.has(child.getAttribute('id') ?? '')) {
        any = true;
        continue;
      }
      if (child.children.length && prune(child)) {
        any = true;
        continue;
      }
      child.remove();
    }
    return any;
  };
  prune(root);
  if (crop) cropRoot(root, crop);
  return serialize(root);
}

function cropRoot(root: Element, crop: Rect) {
  const c = { x: Math.round(crop.x), y: Math.round(crop.y), w: Math.max(1, Math.round(crop.w)), h: Math.max(1, Math.round(crop.h)) };
  root.setAttribute('viewBox', `${c.x} ${c.y} ${c.w} ${c.h}`);
  root.setAttribute('width', String(c.w));
  root.setAttribute('height', String(c.h));
  root.setAttribute('preserveAspectRatio', 'none');
}

/** Crop a whole image to a rectangle (r20 crop -> texture). */
export function cropSvg(svg: string, crop: Rect): string {
  const root = parse(svg);
  cropRoot(root, crop);
  return serialize(root);
}

/** Bounding boxes (in viewBox units) of elements, measured by rendering the SVG off-screen. */
export function measureBBoxes(svg: string, ids: string[]): Record<string, Rect> {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none';
  host.innerHTML = svg;
  document.body.appendChild(host);
  const out: Record<string, Rect> = {};
  try {
    const root = host.querySelector('svg')!;
    const vb = viewBoxRect(root as SVGSVGElement);
    root.setAttribute('width', String(vb.w));
    root.setAttribute('height', String(vb.h));
    root.setAttribute('preserveAspectRatio', 'none');
    const rr = root.getBoundingClientRect();
    const sx = vb.w / (rr.width || vb.w), sy = vb.h / (rr.height || vb.h);
    for (const id of ids) {
      const el = root.querySelector(`[id="${CSS.escape(id)}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) continue;
      out[id] = { x: vb.x + (r.left - rr.left) * sx, y: vb.y + (r.top - rr.top) * sy, w: r.width * sx, h: r.height * sy };
    }
  } finally {
    host.remove();
  }
  return out;
}

/** Union bbox of a set of elements, or null. */
export function measureUnion(svg: string, ids: string[]): Rect | null {
  const m = measureBBoxes(svg, ids);
  return unionRect(Object.values(m));
}
