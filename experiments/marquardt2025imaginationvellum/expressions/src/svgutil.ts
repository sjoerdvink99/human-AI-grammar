// Pure SVG helpers shared by server (validation of generative output) and client (composition).

const MAX_SVG_BYTES = 80_000;

/** Pull the first <svg>…</svg> out of model text, sanitize it and normalise the root. Throws if invalid. */
export function extractSvg(text: string): string {
  const start = text.search(/<svg[\s>]/i);
  const end = text.toLowerCase().lastIndexOf('</svg>');
  if (start < 0 || end < start) throw new Error('model output contained no <svg> element');
  let svg = text.slice(start, end + 6);
  if (svg.length > MAX_SVG_BYTES) throw new Error('model output SVG too large');
  svg = sanitizeSvg(svg);
  const vb = viewBoxOf(svg);
  // Normalise root: keep viewBox, drop fixed width/height so it scales into its box.
  const inner = innerSvg(svg);
  // Default ink so elements without explicit paint render as strokes rather than black fills.
  const out = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb.join(' ')}"><g fill="none" stroke="#222" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</g></svg>`;
  if (!/<(path|line|polyline|polygon|circle|ellipse|rect|text)\b/i.test(inner)) {
    throw new Error('model output SVG has no drawable elements');
  }
  return out;
}

export function sanitizeSvg(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<image\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\s(xlink:)?href\s*=\s*("(?!#)[^"]*"|'(?!#)[^']*')/gi, '')
    .replace(/url\(\s*['"]?(?!#)[^)]*\)/gi, 'none');
}

export function viewBoxOf(svg: string): [number, number, number, number] {
  const root = svg.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const vb = root.match(/viewBox\s*=\s*["']([^"']+)["']/i)?.[1];
  if (vb) {
    const n = vb.trim().split(/[\s,]+/).map(Number);
    if (n.length === 4 && n.every(Number.isFinite) && n[2] > 0 && n[3] > 0) return n as [number, number, number, number];
  }
  const w = Number(root.match(/\bwidth\s*=\s*["']([\d.]+)/i)?.[1]);
  const h = Number(root.match(/\bheight\s*=\s*["']([\d.]+)/i)?.[1]);
  if (w > 0 && h > 0) return [0, 0, w, h];
  return [0, 0, 256, 256];
}

/** Content between the root <svg ...> and </svg>. */
export function innerSvg(svg: string): string {
  const open = svg.match(/<svg\b[^>]*>/i);
  if (!open || open.index === undefined) return '';
  const end = svg.toLowerCase().lastIndexOf('</svg>');
  return svg.slice(open.index + open[0].length, end < 0 ? undefined : end);
}

/** Embed an SVG into a box of a parent SVG, optionally cropping to a sub-rectangle given in 0..1 fractions. */
export function nestSvg(
  svg: string,
  box: { x: number; y: number; w: number; h: number },
  crop?: { x: number; y: number; w: number; h: number },
): string {
  const [vx, vy, vw, vh] = viewBoxOf(svg);
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const vb = [vx + c.x * vw, vy + c.y * vh, c.w * vw, c.h * vh].map((n) => +n.toFixed(2)).join(' ');
  return `<svg x="${r(box.x)}" y="${r(box.y)}" width="${r(box.w)}" height="${r(box.h)}" viewBox="${vb}" preserveAspectRatio="none" overflow="hidden">${innerSvg(svg)}</svg>`;
}

export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const r = (n: number) => +n.toFixed(1);
