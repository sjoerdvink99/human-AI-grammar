// SVG validation / sanitising for visual artifacts (r14, r22, r30). Deterministic helpers, not design steps.

export const BASE_PLACEHOLDER = "BASE_IMAGE_DATA";

/** Pull the <svg>…</svg> out of model text and strip anything executable. Throws when invalid. */
export function sanitizeSvg(text: string): string {
  const m = text.match(/<svg[\s\S]*<\/svg>/i);
  if (!m) throw new Error("output contains no <svg> element");
  let svg = m[0];
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, "");
  svg = svg.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "");
  svg = svg.replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");
  svg = svg.replace(/(href\s*=\s*["'])\s*javascript:[^"']*/gi, "$1#");
  if (!/viewBox=/i.test(svg)) svg = svg.replace(/<svg/i, '<svg viewBox="0 0 512 512"');
  if (!/xmlns=/i.test(svg)) svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return svg;
}

/** Wrap an uploaded raster (data URL) as an SVG with a locked base layer (r22). */
export function wrapRaster(dataUrl: string, width: number, height: number): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><image id="base" href="${dataUrl}" x="0" y="0" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet"/></svg>`;
}

/** Replace the embedded base64 data with a placeholder so the model sees compact markup. */
export function stripBase(svg: string): { compact: string; data?: string } {
  const m = svg.match(/href="(data:[^"]+)"/);
  if (!m) return { compact: svg };
  return { compact: svg.replace(m[1], BASE_PLACEHOLDER), data: m[1] };
}

export function restoreBase(svg: string, data?: string): string {
  return data ? svg.split(BASE_PLACEHOLDER).join(data) : svg;
}
