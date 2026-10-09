// String-level SVG validation and sanitisation (used on the server to validate model output, and in tests).

export class SvgValidationError extends Error {}

/** Extracts the first <svg>…</svg> from model text, strips unsafe content, and forces a viewBox. */
export function sanitizeSvg(raw: string, width: number, height: number): string {
  const start = raw.search(/<svg[\s>]/i);
  const end = raw.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new SvgValidationError('No <svg> element in model output');
  let svg = raw.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("(?!#|data:image\/)[^"]*"|'(?!#|data:image\/)[^']*')/gi, '$1"#"');
  const open = svg.match(/^<svg[^>]*>/i)![0];
  let newOpen = open;
  if (!/viewBox=/i.test(open)) newOpen = newOpen.replace(/^<svg/i, `<svg viewBox="0 0 ${width} ${height}"`);
  if (!/xmlns=/i.test(open)) newOpen = newOpen.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  newOpen = newOpen.replace(/\s(width|height|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '');
  newOpen = newOpen.replace(/^<svg/i, `<svg width="${width}" height="${height}" preserveAspectRatio="none"`);
  svg = newOpen + svg.slice(open.length);
  if (svg.length < 60) throw new SvgValidationError('SVG is empty');
  if ((svg.match(/<[a-z]/gi) ?? []).length < 3) throw new SvgValidationError('SVG has too few elements');
  return svg;
}

/** Prefixes every id (and its references) so several SVGs can be nested in one document. */
export function prefixIds(svg: string, prefix: string): string {
  return svg
    .replace(/\sid\s*=\s*"([^"]+)"/g, (_m, id) => ` id="${prefix}${id}"`)
    .replace(/url\(\s*#([^)\s]+)\s*\)/g, (_m, id) => `url(#${prefix}${id})`)
    .replace(/(href\s*=\s*")#([^"]+)"/g, (_m, a, id) => `${a}#${prefix}${id}"`);
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Reads the viewBox of an SVG (falls back to the given size). */
export function viewBoxOf(svg: string, fallbackW: number, fallbackH: number) {
  const m = svg.match(/viewBox\s*=\s*["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)[\s,]+([-\d.]+)/i);
  if (!m) return { x: 0, y: 0, w: fallbackW, h: fallbackH };
  return { x: +m[1], y: +m[2], w: +m[3], h: +m[4] };
}
