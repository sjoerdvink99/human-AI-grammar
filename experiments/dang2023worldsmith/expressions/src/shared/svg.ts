// Deterministic SVG helpers shared by client and server (parsing, validation, nesting).
import { TILE, type Svg } from './types.ts';

let counter = 0;
export const uid = (p = 'id') =>
  `${p}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Pull the first <svg>…</svg> document out of arbitrary model text. */
export function extractSvg(text: string): string | null {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  return m ? m[0] : null;
}

/**
 * Validation for generative visual output: removes active content and external references,
 * guarantees an xmlns and a viewBox. Throws if the text is not usable SVG.
 */
export function sanitizeSvg(raw: string, defaultViewBox = `0 0 ${TILE} ${TILE}`): Svg {
  let svg = extractSvg(raw);
  if (!svg) throw new Error('Model output contained no <svg> element');
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("|')\s*(javascript:|https?:|\/\/|data:text)[^"']*\2/gi, '$1$2#$2')
    .replace(/@import[^;]*;/gi, '');
  const open = svg.match(/^<svg\b[^>]*>/i);
  if (!open) throw new Error('Malformed <svg> root');
  let tag = open[0];
  if (!/xmlns\s*=/.test(tag)) tag = tag.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox\s*=/.test(tag)) tag = tag.replace(/^<svg/i, `<svg viewBox="${defaultViewBox}"`);
  svg = tag + svg.slice(open[0].length);
  const { inner } = parseSvg(svg);
  if (!/<(path|rect|circle|ellipse|polygon|polyline|line|g|use|text)\b/i.test(inner)) {
    throw new Error('SVG has no drawable elements');
  }
  return svg;
}

/** Split an SVG into its viewBox and inner markup. */
export function parseSvg(svg: Svg): { viewBox: [number, number, number, number]; inner: string } {
  const open = svg.match(/^\s*<svg\b[^>]*>/i);
  if (!open) throw new Error('Not an SVG document');
  const vb = open[0].match(/viewBox\s*=\s*["']([^"']+)["']/i);
  const nums = (vb ? vb[1] : `0 0 ${TILE} ${TILE}`).trim().split(/[\s,]+/).map(Number);
  const viewBox = (nums.length === 4 && nums.every((n) => Number.isFinite(n)) ? nums : [0, 0, TILE, TILE]) as [
    number, number, number, number,
  ];
  const end = svg.lastIndexOf('</svg>');
  return { viewBox, inner: svg.slice(open[0].length, end >= 0 ? end : undefined) };
}

/** Prefix every id (and its references) so several SVGs can be nested in one document. */
export function namespaceIds(svg: string, prefix: string): string {
  const ids = new Set<string>();
  svg.replace(/\sid\s*=\s*["']([^"']+)["']/g, (_, id: string) => (ids.add(id), ''));
  let out = svg;
  for (const id of ids) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`(\\sid\\s*=\\s*["'])${esc}(["'])`, 'g'), `$1${prefix}${id}$2`)
      .replace(new RegExp(`url\\(\\s*#${esc}\\s*\\)`, 'g'), `url(#${prefix}${id})`)
      .replace(new RegExp(`(href\\s*=\\s*["'])#${esc}(["'])`, 'g'), `$1#${prefix}${id}$2`);
  }
  return out;
}

/** Nest an SVG document at (x,y,w,h) inside another document. */
export function nest(svg: Svg, x: number, y: number, w: number, h: number, prefix = uid('n')): string {
  const { viewBox, inner } = parseSvg(namespaceIds(svg, prefix + '-'));
  return `<svg x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" viewBox="${viewBox.join(' ')}" preserveAspectRatio="none" overflow="hidden">${inner}</svg>`;
}

export const wrap = (w: number, h: number, inner: string): Svg =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${inner}</svg>`;

export const r = (n: number) => Math.round(n * 10) / 10;

export const svgDataUrl = (svg: Svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
