// Deterministic SVG/PNG utilities used by tool steps.
import { Resvg } from '@resvg/resvg-js';
import { PNG } from 'pngjs';

export const SIZE = 512;

/** Sanitize a model-written SVG and normalise it to a 512x512 canvas. Throws if it does not render. */
export function sanitizeSvg(raw: string, width = SIZE, height = SIZE): string {
  let s = String(raw).trim();
  const start = s.indexOf('<svg');
  const end = s.lastIndexOf('</svg>');
  if (start < 0 || end < 0) throw new Error('not an SVG document');
  s = s.slice(start, end + 6);
  s = s
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*["'])(?!#|data:image\/)[^"']*(["'])/gi, '$1#$2');
  // Normalise root attributes.
  const rootEnd = s.indexOf('>');
  const rootTag = s.slice(0, rootEnd + 1);
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/i.exec(rootTag)?.[1] ?? `0 0 ${width} ${height}`;
  s = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${viewBox}" width="${width}" height="${height}">` + s.slice(rootEnd + 1);
  renderPng(s, width); // throws on invalid markup
  return s;
}

export function renderPng(svg: string, width = SIZE): Buffer {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, background: 'white' });
  return Buffer.from(r.render().asPng());
}

/** Inner markup and viewBox of a root <svg>. */
export function svgParts(svg: string): { viewBox: string; inner: string } {
  const rootEnd = svg.indexOf('>');
  const viewBox = /viewBox\s*=\s*["']([^"']+)["']/i.exec(svg.slice(0, rootEnd))?.[1] ?? `0 0 ${SIZE} ${SIZE}`;
  return { viewBox, inner: svg.slice(rootEnd + 1, svg.lastIndexOf('</svg>')) };
}

/** Prefix all ids (and references to them) so two SVGs can share a document. */
export function prefixIds(markup: string, prefix: string): string {
  const ids = new Set<string>();
  markup.replace(/\sid\s*=\s*["']([^"']+)["']/g, (_m, id) => (ids.add(id), ''));
  let out = markup;
  for (const id of ids) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out
      .replace(new RegExp(`(\\sid\\s*=\\s*["'])${esc}(["'])`, 'g'), `$1${prefix}${id}$2`)
      .replace(new RegExp(`url\\(\\s*#${esc}\\s*\\)`, 'g'), `url(#${prefix}${id})`)
      .replace(new RegExp(`(href\\s*=\\s*["'])#${esc}(["'])`, 'g'), `$1#${prefix}${id}$2`);
  }
  return out;
}

/** Find the element <svg id="ID" ...>...</svg> in a document, respecting nested <svg>s. */
export function extractSvgById(doc: string, id: string): string | null {
  const re = new RegExp(`<svg\\b[^>]*\\bid\\s*=\\s*["']${id}["'][^>]*>`, 'i');
  const m = re.exec(doc);
  if (!m) return null;
  let depth = 0;
  const tag = /<svg\b[^>]*?(\/?)>|<\/svg>/gi;
  tag.lastIndex = m.index;
  let t: RegExpExecArray | null;
  while ((t = tag.exec(doc))) {
    if (t[0].startsWith('</')) depth--;
    else if (t[1] !== '/') depth++;
    if (depth === 0) return doc.slice(m.index, t.index + t[0].length);
  }
  return null;
}

/** Turn a black/white mask into a translucent red overlay (for showing the mask to a model). */
export function tintMask(maskPng: Buffer): Buffer {
  const m = PNG.sync.read(maskPng);
  const out = new PNG({ width: m.width, height: m.height });
  for (let i = 0; i < m.data.length; i += 4) {
    const on = m.data[i] > 127;
    out.data[i] = 255;
    out.data[i + 1] = 0;
    out.data[i + 2] = 60;
    out.data[i + 3] = on ? 110 : 0;
  }
  return PNG.sync.write(out);
}

export function pngToDataUrl(buf: Buffer): string {
  return `data:image/png;base64,${buf.toString('base64')}`;
}

export function dataUrlToBuffer(url: string): Buffer {
  const m = /^data:image\/png;base64,(.+)$/.exec(url);
  if (!m) throw new Error('mask must be a PNG data URL');
  return Buffer.from(m[1], 'base64');
}

/** Normalise a painted mask to an opaque black/white PNG (white = edit) and return its bounding box. */
export function normaliseMask(buf: Buffer): { png: Buffer; bbox: [number, number, number, number] | null; coverage: number } {
  const src = PNG.sync.read(buf);
  const out = new PNG({ width: SIZE, height: SIZE });
  let minX = SIZE, minY = SIZE, maxX = -1, maxY = -1, count = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const sx = Math.floor((x * src.width) / SIZE);
      const sy = Math.floor((y * src.height) / SIZE);
      const a = src.data[(sy * src.width + sx) * 4 + 3];
      const on = a > 32;
      const o = (y * SIZE + x) * 4;
      const v = on ? 255 : 0;
      out.data[o] = out.data[o + 1] = out.data[o + 2] = v;
      out.data[o + 3] = 255;
      if (on) {
        count++;
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }
  return { png: PNG.sync.write(out), bbox: maxX < 0 ? null : [minX, minY, maxX, maxY], coverage: count / (SIZE * SIZE) };
}
