// Validation and compositing of generated schemes (SVG). Used by the backend to validate
// every generative output and to enforce that inpainting only changes the masked region.
import { IMAGE_H, IMAGE_W } from "../domain/types";
import type { MaskedRegion } from "../domain/types";

export const MAX_SVG_BYTES = 400_000;

export class SvgValidationError extends Error {}

function stripFences(text: string): string {
  return text.replace(/```(?:svg|xml|html)?/gi, "");
}

function assertSafe(markup: string): void {
  const banned: [RegExp, string][] = [
    [/<script/i, "contains <script>"],
    [/<foreignObject/i, "contains <foreignObject>"],
    [/\son[a-z]+\s*=/i, "contains an event-handler attribute"],
    [/javascript:/i, "contains a javascript: URL"],
    [/(?:href|src)\s*=\s*["']\s*(?:https?:)?\/\//i, "references an external resource"],
    [/<!ENTITY/i, "declares entities"],
  ];
  for (const [re, why] of banned) if (re.test(markup)) throw new SvgValidationError(`SVG ${why}`);
}

function assertBalanced(markup: string, tag: string): void {
  const open = (markup.match(new RegExp(`<${tag}[\\s>]`, "gi")) ?? []).length;
  const close = (markup.match(new RegExp(`</${tag}>`, "gi")) ?? []).length;
  if (open !== close) throw new SvgValidationError(`unbalanced <${tag}> tags (${open} open, ${close} close)`);
}

/** Extract a full SVG document from model text, validate it, and normalise its size. */
export function validateSvg(text: string): string {
  const t = stripFences(text);
  const start = t.search(/<svg[\s>]/i);
  const end = t.toLowerCase().lastIndexOf("</svg>");
  if (start < 0 || end < 0 || end < start) throw new SvgValidationError("no <svg>…</svg> document found");
  let svg = t.slice(start, end + 6).trim();
  if (svg.length > MAX_SVG_BYTES) throw new SvgValidationError(`SVG too large (${svg.length} bytes)`);
  assertSafe(svg);
  assertBalanced(svg, "svg");
  assertBalanced(svg, "g");
  // Normalise root attributes: fixed canvas so masks/anchors line up with the image.
  svg = svg.replace(/<svg([^>]*)>/i, (_m, attrs: string) => {
    let a = attrs
      .replace(/\s(width|height|viewBox|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/gi, "");
    if (!/xmlns\s*=/.test(a)) a += ' xmlns="http://www.w3.org/2000/svg"';
    return `<svg${a} width="${IMAGE_W}" height="${IMAGE_H}" viewBox="0 0 ${IMAGE_W} ${IMAGE_H}">`;
  });
  return svg;
}

/** Extract a single <g>…</g> fragment (inpainting output). */
export function validateFragment(text: string): string {
  const t = stripFences(text);
  const start = t.search(/<g[\s>]/i);
  const end = t.toLowerCase().lastIndexOf("</g>");
  if (start < 0 || end < 0 || end < start) throw new SvgValidationError("no <g>…</g> fragment found");
  const frag = t.slice(start, end + 4).trim();
  if (frag.length > MAX_SVG_BYTES / 2) throw new SvgValidationError("fragment too large");
  if (/<svg[\s>]/i.test(frag)) throw new SvgValidationError("fragment must not contain <svg>");
  assertSafe(frag);
  assertBalanced(frag, "g");
  return frag;
}

/** Prefix all ids (and references to them) inside a fragment to avoid collisions. */
export function prefixIds(fragment: string, prefix: string): string {
  const ids = [...fragment.matchAll(/\sid\s*=\s*["']([^"']+)["']/g)].map((m) => m[1]);
  let out = fragment;
  for (const id of ids) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out
      .replace(new RegExp(`(\\sid\\s*=\\s*["'])${esc}(["'])`, "g"), `$1${prefix}${id}$2`)
      .replace(new RegExp(`url\\(#${esc}\\)`, "g"), `url(#${prefix}${id})`)
      .replace(new RegExp(`(href\\s*=\\s*["'])#${esc}(["'])`, "g"), `$1#${prefix}${id}$2`);
  }
  return out;
}

/**
 * regenerated_scheme = scheme with the new fragment drawn only inside masked_region.
 * The clip-path is what guarantees the edit stays local, whatever the model returned.
 */
export function compositeInpaint(scheme: string, fragment: string, region: MaskedRegion, editId: string): string {
  const circles = region.stamps
    .map((s) => `<circle cx="${s.x.toFixed(1)}" cy="${s.y.toFixed(1)}" r="${s.r.toFixed(1)}"/>`)
    .join("");
  const clipId = `${editId}-clip`;
  const frag = prefixIds(fragment, `${editId}-`);
  const layer =
    `<g id="${editId}" data-edit="inpaint">` +
    `<defs><clipPath id="${clipId}">${circles}</clipPath></defs>` +
    `<g clip-path="url(#${clipId})">${frag}</g></g>`;
  const end = scheme.toLowerCase().lastIndexOf("</svg>");
  return scheme.slice(0, end) + layer + scheme.slice(end);
}

export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
