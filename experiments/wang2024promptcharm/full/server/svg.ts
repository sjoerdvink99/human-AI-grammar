// Validation and sanitizing of generative SVG output (model_2 and model_3).
import type { MaskDab } from "../shared/types";
import { IMAGE_SIZE } from "../shared/types";

export function extractSvg(text: string): string {
  const start = text.search(/<svg[\s>]/i);
  const end = text.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < start) throw new Error("model output contained no <svg> element");
  return text.slice(start, end + 6);
}

/** Remove anything executable or external; images are only ever shown through <img>, but stay strict. */
export function sanitizeSvg(svg: string): string {
  let s = svg
    .replace(/<script[\s\S]*?<\/script\s*>/gi, "")
    .replace(/<foreignObject[\s\S]*?<\/foreignObject\s*>/gi, "")
    .replace(/<(image|use|a)\b[^>]*\bhref\s*=\s*"(?!#)[^"]*"[^>]*\/?>/gi, "")
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, "");
  // normalise the root element to a 512×512 canvas
  s = s.replace(/<svg\b[^>]*>/i, (root) => {
    let r = root.replace(/\s(width|height)\s*=\s*"[^"]*"/gi, "");
    if (!/viewBox/i.test(r)) r = r.replace(/<svg/i, `<svg viewBox="0 0 ${IMAGE_SIZE} ${IMAGE_SIZE}"`);
    if (!/xmlns=/.test(r)) r = r.replace(/<svg/i, `<svg xmlns="http://www.w3.org/2000/svg"`);
    return r.replace(/<svg/i, `<svg width="${IMAGE_SIZE}" height="${IMAGE_SIZE}"`);
  });
  return s;
}

export function innerSvg(svg: string): string {
  const open = /<svg\b[^>]*>/i.exec(svg);
  if (!open) return svg;
  return svg.slice(open.index + open[0].length, svg.toLowerCase().lastIndexOf("</svg>"));
}

export function rootSvgTag(svg: string): string {
  return /<svg\b[^>]*>/i.exec(svg)?.[0] ?? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">`;
}

export function maskBounds(mask: MaskDab[]) {
  const x0 = Math.max(0, Math.min(...mask.map((d) => d.x - d.r)));
  const y0 = Math.max(0, Math.min(...mask.map((d) => d.y - d.r)));
  const x1 = Math.min(IMAGE_SIZE, Math.max(...mask.map((d) => d.x + d.r)));
  const y1 = Math.min(IMAGE_SIZE, Math.max(...mask.map((d) => d.y + d.r)));
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

/**
 * Composite the inpainting result: the original image is kept untouched and the model's new content is
 * drawn on top, clipped to the brushed mask, so only masked pixels change.
 */
export function compositeInpaint(original: string, fragment: string, mask: MaskDab[], id: string): string {
  const clip = mask.map((d) => `<circle cx="${d.x.toFixed(1)}" cy="${d.y.toFixed(1)}" r="${d.r.toFixed(1)}"/>`).join("");
  const cleanFragment = sanitizeFragment(innerSvgOrFragment(fragment)).replace(/\sdata-attn\s*=\s*"[^"]*"/g, "");
  return (
    rootSvgTag(original) +
    innerSvg(original) +
    `<defs><clipPath id="${id}">${clip}</clipPath></defs>` +
    `<g clip-path="url(#${id})" data-inpaint="${id}">${cleanFragment}</g></svg>`
  );
}

function sanitizeFragment(fragment: string): string {
  return innerSvg(sanitizeSvg(`<svg xmlns="http://www.w3.org/2000/svg">${fragment}</svg>`));
}

function innerSvgOrFragment(text: string): string {
  return /<svg[\s>]/i.test(text) ? innerSvg(extractSvg(text)) : text;
}
