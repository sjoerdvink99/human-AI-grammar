// Validation of generative SVG output (the "~" steps): extract, sanitize, and normalize size.

export function extractSvg(text: string): string {
  const s = text.search(/<svg[\s>]/i);
  const e = text.toLowerCase().lastIndexOf('</svg>');
  if (s < 0 || e < s) throw new Error('model output contained no <svg> document');
  return text.slice(s, e + 6);
}

export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(xlink:)?href\s*=\s*("|')\s*(https?:|javascript:)[^"']*\2/gi, '')
    .replace(/@import[^;]*;/gi, '');
}

/** Ensure the root has a viewBox and the requested pixel size. */
export function normalizeSvg(svg: string, width: number, height: number): string {
  const m = svg.match(/<svg\b[^>]*>/i);
  if (!m) throw new Error('invalid svg');
  let open = m[0];
  const getAttr = (name: string) => open.match(new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
  let viewBox = getAttr('viewBox');
  if (!viewBox) {
    const w = parseFloat(getAttr('width') ?? '') || width;
    const h = parseFloat(getAttr('height') ?? '') || height;
    viewBox = `0 0 ${w} ${h}`;
  }
  open = open
    .replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/<svg\b/i, `<svg width="${width}" height="${height}" viewBox="${viewBox}" preserveAspectRatio="xMidYMid slice"`);
  if (!/xmlns\s*=/.test(open)) open = open.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  if (/xlink:/.test(svg) && !/xmlns:xlink/.test(open))
    open = open.replace(/<svg\b/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
  return svg.replace(m[0], open);
}

export function validSvg(text: string, width: number, height: number): string {
  const svg = normalizeSvg(sanitizeSvg(extractSvg(text)), width, height);
  if (svg.length < 80) throw new Error('svg output too small to be an image');
  return svg;
}
