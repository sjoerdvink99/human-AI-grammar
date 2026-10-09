// SVG utilities (browser DOM): tagging elements for segmentation/depth, measuring, subsetting, rasterising.
import type { Box, Rect01 } from '../state/types';

const SKIP = new Set(['defs', 'style', 'title', 'desc', 'metadata', 'filter', 'lineargradient', 'radialgradient', 'clippath', 'mask', 'pattern', 'symbol']);
const NS = 'http://www.w3.org/2000/svg';

export function parseSvg(svg: string): SVGSVGElement {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const root = doc.documentElement as unknown as SVGSVGElement;
  if (doc.querySelector('parsererror') || root.nodeName.toLowerCase() !== 'svg') throw new Error('invalid SVG output');
  return root;
}

/** Client-side validation of generated SVG; returns a normalised string with width/height set. */
export function validateSvg(svg: string): string {
  const root = parseSvg(svg);
  const vb = viewBoxOf(root);
  if (!root.getAttribute('width')) root.setAttribute('width', String(vb.w));
  if (!root.getAttribute('height')) root.setAttribute('height', String(vb.h));
  return new XMLSerializer().serializeToString(root);
}

export function viewBoxOf(root: SVGSVGElement | string): Box {
  const el = typeof root === 'string' ? parseSvg(root) : root;
  const vb = el.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number);
  if (vb && vb.length === 4 && vb.every(Number.isFinite)) return { x: vb[0], y: vb[1], w: vb[2], h: vb[3] };
  return { x: 0, y: 0, w: Number(el.getAttribute('width')) || 512, h: Number(el.getAttribute('height')) || 512 };
}

/** The element whose children are "objects": the root, or a single wrapping <g>. */
function container(root: Element): Element {
  let c: Element = root;
  for (let i = 0; i < 3; i++) {
    const kids = [...c.children].filter((k) => !SKIP.has(k.tagName.toLowerCase()));
    if (kids.length === 1 && kids[0].tagName.toLowerCase() === 'g' && kids[0].children.length > 1) c = kids[0];
    else break;
  }
  return c;
}

export interface TaggedElement { k: number; tag: string; id?: string; bbox?: [number, number, number, number] }

/** Tag object-level elements with data-k and measure their boxes (needed by model_3 and model_5). */
export function tagElements(svg: string): { svg: string; elements: TaggedElement[] } {
  const root = parseSvg(svg);
  const c = container(root);
  const elements: TaggedElement[] = [];
  [...c.children].forEach((el) => {
    if (SKIP.has(el.tagName.toLowerCase())) return;
    const k = elements.length;
    el.setAttribute('data-k', String(k));
    elements.push({ k, tag: el.tagName, id: el.getAttribute('id') || undefined });
  });
  const tagged = new XMLSerializer().serializeToString(root);
  const boxes = measureElements(tagged);
  elements.forEach((e) => {
    const b = boxes[e.k];
    if (b) e.bbox = [Math.round(b.x), Math.round(b.y), Math.round(b.w), Math.round(b.h)];
  });
  return { svg: tagged, elements };
}

/** Bounding boxes (viewBox coordinates) of each [data-k] element, measured by rendering off-screen. */
export function measureElements(taggedSvg: string): Record<number, Box> {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:512px;height:512px;visibility:hidden;';
  document.body.appendChild(host);
  try {
    const root = document.importNode(parseSvg(taggedSvg), true) as unknown as SVGSVGElement;
    const vb = viewBoxOf(root);
    root.setAttribute('width', '512');
    root.setAttribute('height', String((512 * vb.h) / vb.w));
    root.setAttribute('preserveAspectRatio', 'none');
    host.appendChild(root);
    const rr = root.getBoundingClientRect();
    const sx = vb.w / rr.width, sy = vb.h / rr.height;
    const out: Record<number, Box> = {};
    root.querySelectorAll('[data-k]').forEach((el) => {
      const r = el.getBoundingClientRect();
      const k = Number(el.getAttribute('data-k'));
      if (r.width === 0 && r.height === 0) return;
      const x = vb.x + (r.left - rr.left) * sx, y = vb.y + (r.top - rr.top) * sy;
      // clamp to the image
      const x0 = Math.max(vb.x, x), y0 = Math.max(vb.y, y);
      const x1 = Math.min(vb.x + vb.w, x + r.width * sx), y1 = Math.min(vb.y + vb.h, y + r.height * sy);
      if (x1 > x0 && y1 > y0) out[k] = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    });
    return out;
  } finally {
    host.remove();
  }
}

export function unionBox(boxes: Box[]): Box | null {
  if (!boxes.length) return null;
  const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Keep only the given [data-k] elements; optionally crop the viewBox to `crop`. Used for segments, assets and layers. */
export function subsetSvg(taggedSvg: string, keep: number[], crop?: Box): string {
  const root = parseSvg(taggedSvg);
  const set = new Set(keep);
  root.querySelectorAll('[data-k]').forEach((el) => {
    if (!set.has(Number(el.getAttribute('data-k')))) el.remove();
  });
  if (crop) {
    root.setAttribute('viewBox', `${crop.x} ${crop.y} ${crop.w} ${crop.h}`);
    const scale = 512 / Math.max(crop.w, crop.h);
    root.setAttribute('width', String(Math.round(crop.w * scale)));
    root.setAttribute('height', String(Math.round(crop.h * scale)));
  }
  return new XMLSerializer().serializeToString(root);
}

/** region (0..1 of the displayed image) -> box in viewBox coordinates */
export function rectToBox(svg: string, r: Rect01): Box {
  const vb = viewBoxOf(svg);
  return { x: vb.x + r.x * vb.w, y: vb.y + r.y * vb.h, w: r.w * vb.w, h: r.h * vb.h };
}

/** P10 [tool translate]: inpaint_region_1 -> inpaint_mask_1 (rectangle mask in image coordinates). */
export const regionToMask = rectToBox;

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function svgAspect(svg: string): number {
  try {
    const vb = viewBoxOf(svg);
    return vb.w / vb.h || 1;
  } catch {
    return 1;
  }
}

/** Rasterise an SVG to a canvas (for three.js textures). */
export function svgToCanvas(svg: string, maxSize = 1024): Promise<HTMLCanvasElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const aspect = svgAspect(svg);
      const w = aspect >= 1 ? maxSize : Math.round(maxSize * aspect);
      const h = aspect >= 1 ? Math.round(maxSize / aspect) : maxSize;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      c.getContext('2d')!.drawImage(img, 0, 0, w, h);
      resolve(c);
    };
    img.onerror = () => reject(new Error('could not rasterise SVG'));
    let s = svg;
    try {
      const root = parseSvg(svg);
      root.setAttribute('width', String(maxSize));
      root.setAttribute('height', String(Math.round(maxSize / svgAspect(svg))));
      root.setAttribute('preserveAspectRatio', 'none');
      s = new XMLSerializer().serializeToString(root);
    } catch { /* use as is */ }
    img.src = svgDataUrl(s);
  });
}

export { NS };
