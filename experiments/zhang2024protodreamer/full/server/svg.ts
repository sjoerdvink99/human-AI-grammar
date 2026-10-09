// Deterministic SVG handling: validation of generated output, rasterizing for model input,
// and mask compositing that keeps everything outside a mask unchanged.
import { Resvg } from '@resvg/resvg-js';

export function dataUrlToBuffer(dataUrl: string): Buffer {
  const m = dataUrl.match(/^data:[^;,]+(;base64)?,(.*)$/s);
  if (!m) throw new Error('not a data URL');
  return m[1] ? Buffer.from(m[2], 'base64') : Buffer.from(decodeURIComponent(m[2]));
}

export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

/**
 * Validate and normalize a model-written SVG: strip scripts and external references,
 * force the canvas size, and make sure it renders.
 */
export function normalizeSvg(raw: string, width: number, height: number): string {
  const m = raw.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error('output contains no <svg> element');
  let svg = m[0];
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("|')(?!#|data:image\/)[^"']*\2/gi, '');
  const open = svg.match(/^<svg\b[^>]*>/i)![0];
  const viewBox = open.match(/viewBox\s*=\s*("|')([^"']+)\1/i)?.[2] ?? `0 0 ${width} ${height}`;
  const kept = open
    .replace(/^<svg\b/i, '')
    .replace(/>$/, '')
    .replace(/\s(width|height|viewBox|xmlns|xmlns:xlink|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\/$/, '');
  const newOpen = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="${viewBox}" preserveAspectRatio="none"${kept}>`;
  svg = newOpen + svg.slice(open.length);
  rasterize(svg, 64); // throws when the SVG is invalid
  return svg;
}

export function rasterize(svg: string, fitWidth?: number): Buffer {
  const r = new Resvg(svg, fitWidth ? { fitTo: { mode: 'width', value: fitWidth } } : undefined);
  return r.render().asPng();
}

export interface CompositeLayer {
  svg: string;
  /** PNG data URL: white/opaque where the layer applies, transparent elsewhere */
  maskPng: string;
}

/** Overlay each layer on the base, clipped (with a soft edge) to its mask. */
export function compositeMasked(base: string, width: number, height: number, layers: CompositeLayer[]): string {
  const feather = Math.max(1, Math.round(Math.max(width, height) / 300));
  const defs = layers
    .map(
      (l, i) =>
        `<mask id="m${i}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}">` +
        `<image href="${l.maskPng}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" filter="url(#feather)"/></mask>`,
    )
    .join('');
  const body = layers
    .map(
      (l, i) =>
        `<image href="${svgDataUri(l.svg)}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none" mask="url(#m${i})"/>`,
    )
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><filter id="feather" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="${feather}"/></filter>${defs}</defs>` +
    `<image href="${svgDataUri(base)}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="none"/>` +
    body +
    `</svg>`
  );
}

/** Draw anchors and displacement arrows over a scheme, for the model_3 prompt. */
export function annotateDrag(
  base: string,
  width: number,
  height: number,
  anchors: { x: number; y: number }[],
  displacements: { dx: number; dy: number }[],
): string {
  const r = Math.max(4, Math.round(Math.max(width, height) / 90));
  const marks = anchors
    .map((a, i) => {
      const d = displacements[i] ?? { dx: 0, dy: 0 };
      const tx = a.x + d.dx;
      const ty = a.y + d.dy;
      return (
        `<line x1="${a.x}" y1="${a.y}" x2="${tx}" y2="${ty}" stroke="#ff00aa" stroke-width="${r / 2}" marker-end="url(#ah)"/>` +
        `<circle cx="${a.x}" cy="${a.y}" r="${r}" fill="#ff00aa" stroke="white" stroke-width="2"/>` +
        `<text x="${a.x + r * 1.5}" y="${a.y - r * 1.5}" font-size="${r * 3}" font-family="sans-serif" fill="#ff00aa" stroke="white" stroke-width="1">${i + 1}</text>`
      );
    })
    .join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><marker id="ah" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#ff00aa"/></marker></defs>` +
    `<image href="${svgDataUri(base)}" width="${width}" height="${height}" preserveAspectRatio="none"/>${marks}</svg>`
  );
}
