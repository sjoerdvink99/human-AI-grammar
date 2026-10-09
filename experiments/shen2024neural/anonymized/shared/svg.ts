// String-level SVG helpers usable on server and client (no DOM).
import type { Rect } from './types';

export const SVG_NS = 'http://www.w3.org/2000/svg';

/** Pull the first <svg>…</svg> document out of model text. */
export function extractSvg(text: string): string | null {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  return m ? m[0] : null;
}

/** Remove anything executable or external from an SVG document. */
export function sanitizeSvg(svg: string): string {
  let s = svg;
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<script[^>]*\/>/gi, '');
  s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  // hrefs: allow only fragment refs and inline images
  s = s.replace(/\s(xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi, (all, _x, _q, a, b) => {
    const v = (a ?? b ?? '').trim();
    return v.startsWith('#') || v.startsWith('data:image/') ? all : '';
  });
  s = s.replace(/@import[^;]*;/gi, '');
  // HTML named entities are not valid XML
  s = s.replace(/&(?!(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);)/gi, '&amp;');
  return ensureNamespaces(s);
}

/** Declare the svg and xlink namespaces on the root (composed documents may use xlink: in nested parts). */
export function ensureNamespaces(svg: string): string {
  let s = svg.replace(/^[\s\S]*?(?=<svg\b)/i, '');
  const rootEnd = s.indexOf('>');
  let root = s.slice(0, rootEnd);
  if (!/\sxmlns=/.test(root)) root = root.replace(/<svg/i, `<svg xmlns="${SVG_NS}"`);
  if (/xlink:/.test(s) && !/xmlns:xlink=/.test(root)) root = root.replace(/<svg/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  s = root + s.slice(rootEnd);
  return s;
}

/** viewBox size of an SVG document. */
export function svgSize(svg: string): { width: number; height: number } {
  const vb = svg.match(/viewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i);
  if (vb) return { width: parseFloat(vb[3]), height: parseFloat(vb[4]) };
  const w = svg.match(/<svg[^>]*\swidth\s*=\s*["']([\d.]+)/i);
  const h = svg.match(/<svg[^>]*\sheight\s*=\s*["']([\d.]+)/i);
  return { width: w ? parseFloat(w[1]) : 512, height: h ? parseFloat(h[1]) : 512 };
}

/** All id attribute values in a document. */
export function svgIds(svg: string): Set<string> {
  const ids = new Set<string>();
  for (const m of svg.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)) ids.add(m[1]);
  return ids;
}

/** Validation applied to every generative visual output. Returns an error or null. */
export function validateSvg(svg: string | null, opts: { maxBytes?: number } = {}): string | null {
  if (!svg) return 'no <svg> element in output';
  if (!/viewBox/i.test(svg.slice(0, svg.indexOf('>') + 1))) return 'svg has no viewBox';
  if (svg.length > (opts.maxBytes ?? 200_000)) return 'svg too large';
  const opens = (svg.match(/<svg\b/gi) || []).length;
  const closes = (svg.match(/<\/svg>/gi) || []).length;
  if (opens !== closes) return 'svg is truncated';
  return null;
}

export function toDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}

export function rectArea(r: Rect): number {
  return Math.max(0, r.w) * Math.max(0, r.h);
}

export function rectIntersection(a: Rect, b: Rect): Rect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  return { x, y, w: Math.max(0, x2 - x), h: Math.max(0, y2 - y) };
}

export function iou(a: Rect, b: Rect): number {
  const i = rectArea(rectIntersection(a, b));
  const u = rectArea(a) + rectArea(b) - i;
  return u > 0 ? i / u : 0;
}

export function unionRect(rects: Rect[]): Rect | null {
  if (!rects.length) return null;
  let x = Infinity, y = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const r of rects) {
    x = Math.min(x, r.x); y = Math.min(y, r.y);
    x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h);
  }
  return { x, y, w: x2 - x, h: y2 - y };
}

/** Normalise a rect dragged in any direction. */
export function normRect(a: { x: number; y: number }, b: { x: number; y: number }): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}
