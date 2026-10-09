// Deterministic SVG handling: sanitising model output and compositing inpainting results.
import { MASK_GRID, type InpaintingMask } from "../../shared/types.ts";

export const SIZE = 512;

/** Validate and sanitise model-produced SVG. Throws if it is not a usable SVG document. */
export function sanitizeSvg(raw: string): string {
  let svg = raw.trim().replace(/^```(?:svg|xml)?\s*|```$/g, "").trim();
  const start = svg.indexOf("<svg");
  const end = svg.lastIndexOf("</svg>");
  if (start === -1 || end === -1) throw new Error("model output is not an SVG document");
  svg = svg.slice(start, end + 6);
  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, "")
    .replace(/(?:xlink:)?href\s*=\s*("|')(?!#|data:image\/)[^"']*\1/gi, "");
  // Force a fixed canvas size so attention coordinates and masks line up.
  svg = svg.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    let a = attrs.replace(/\s(width|height)\s*=\s*("[^"]*"|'[^']*')/gi, "");
    if (!/viewBox/i.test(a)) a += ` viewBox="0 0 ${SIZE} ${SIZE}"`;
    if (!/xmlns=/.test(a)) a += ` xmlns="http://www.w3.org/2000/svg"`;
    return `<svg${a} width="${SIZE}" height="${SIZE}">`;
  });
  if (svg.length > 200_000) throw new Error("SVG too large");
  return svg;
}

/** Prefix all ids in an SVG so two documents can be nested without collisions. */
export function prefixIds(svg: string, prefix: string): string {
  return svg
    .replace(/\bid\s*=\s*"([^"]+)"/g, (_m, id) => `id="${prefix}${id}"`)
    .replace(/url\(\s*#([^)\s]+)\s*\)/g, (_m, id) => `url(#${prefix}${id})`)
    .replace(/((?:xlink:)?href)\s*=\s*"#([^"]+)"/g, (_m, a, id) => `${a}="#${prefix}${id}"`);
}

/** Mask cells as rectangles in image coordinates (one rect per horizontal run). */
export function maskRects(mask: InpaintingMask): { x: number; y: number; w: number; h: number }[] {
  const cell = SIZE / MASK_GRID;
  const rects: { x: number; y: number; w: number; h: number }[] = [];
  mask.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      if (!row[x]) { x++; continue; }
      const s = x;
      while (x < row.length && row[x]) x++;
      rects.push({ x: s * cell, y: y * cell, w: (x - s) * cell, h: cell });
    }
  });
  return rects;
}

export function maskBounds(mask: InpaintingMask) {
  const rs = maskRects(mask);
  if (!rs.length) return null;
  const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Keep the original image outside the mask and the model's image inside it. */
export function compositeInpaint(original: string, edited: string, mask: InpaintingMask): string {
  const tag = Math.random().toString(36).slice(2, 7);
  const clip = maskRects(mask).map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`).join("");
  const nest = (svg: string, p: string) =>
    prefixIds(svg, p).replace(/<svg\b/, `<svg x="0" y="0"`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}" width="${SIZE}" height="${SIZE}"><defs><clipPath id="mask-${tag}">${clip}</clipPath></defs>${nest(original, `o${tag}-`)}<g clip-path="url(#mask-${tag})">${nest(edited, `e${tag}-`)}</g></svg>`;
}
