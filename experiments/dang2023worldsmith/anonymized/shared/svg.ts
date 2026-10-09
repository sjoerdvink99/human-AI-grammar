// Validation and sanitization of generative SVG output, plus helpers to nest SVGs.

export const SIZE = 512;

/** Extract the first <svg>…</svg> from model text, sanitize it and normalize its viewport. Throws if invalid. */
export function extractSvg(text: string): string {
  const fenced = text.replace(/```(?:svg|xml|html)?/gi, '');
  const start = fenced.search(/<svg[\s>]/i);
  const end = fenced.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('Model output contained no complete <svg> element');
  return sanitizeSvg(fenced.slice(start, end + 6));
}

export function sanitizeSvg(svg: string): string {
  let s = svg;
  s = s.replace(/<script[\s\S]*?<\/script\s*>/gi, '');
  s = s.replace(/<script[^>]*\/>/gi, '');
  s = s.replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, '');
  s = s.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
  // only allow internal references and data: URIs
  s = s.replace(/\s(xlink:)?href\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, _x, _q, a, b) => {
    const v = (a ?? b ?? '').trim();
    return v.startsWith('#') || v.startsWith('data:image/') ? m : '';
  });
  s = s.replace(/url\(\s*(?!['"]?#)[^)]*\)/gi, 'none');
  // normalize root element: viewBox, size, namespace
  s = s.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    let a = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    if (!/viewBox\s*=/.test(a)) a += ` viewBox="0 0 ${SIZE} ${SIZE}"`;
    if (!/xmlns\s*=/.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    if (/xlink:/.test(s) && !/xmlns:xlink/.test(a)) a += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
    return `<svg${a} width="${SIZE}" height="${SIZE}">`;
  });
  if (s.length < 60 || !/<(path|rect|circle|ellipse|polygon|polyline|line|g|text|image)\b/i.test(s)) {
    throw new Error('SVG has no drawable content');
  }
  return s;
}

/** Prefix every id (and references to it) so several SVGs can be nested in one document without clashes. */
export function prefixIds(svg: string, prefix: string): string {
  const ids = new Set<string>();
  svg.replace(/\sid\s*=\s*["']([^"']+)["']/g, (_m, id) => {
    ids.add(id);
    return '';
  });
  let s = svg;
  for (const id of ids) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s
      .replace(new RegExp(`(\\sid\\s*=\\s*["'])${esc}(["'])`, 'g'), `$1${prefix}${id}$2`)
      .replace(new RegExp(`url\\(\\s*#${esc}\\s*\\)`, 'g'), `url(#${prefix}${id})`)
      .replace(new RegExp(`(href\\s*=\\s*["'])#${esc}(["'])`, 'g'), `$1#${prefix}${id}$2`);
  }
  return s;
}

/** Turn a full <svg> document into a nested <svg> placed at box (in parent coordinates). */
export function nestSvg(svg: string, box: { x: number; y: number; w: number; h: number }, prefix: string): string {
  const p = prefixIds(svg, prefix);
  return p.replace(/<svg\b([^>]*)>/i, (_m, attrs: string) => {
    const a = attrs.replace(/\s(x|y|width|height|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '');
    return `<svg${a} x="${round(box.x)}" y="${round(box.y)}" width="${round(box.w)}" height="${round(box.h)}" preserveAspectRatio="none">`;
  });
}

function round(n: number) {
  return Math.round(n * 10) / 10;
}

export function svgToDataUrl(svg: string): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
