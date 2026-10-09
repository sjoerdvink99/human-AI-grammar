// tool_2 (and SVG helpers): deterministic composition / decomposition of images.
import { DOMParser, XMLSerializer, type Element, type Node } from "@xmldom/xmldom";
import { Resvg } from "@resvg/resvg-js";
import type { ImageItem, Region } from "../src/types.js";

export const SIZE = 512;
export const GAP = 24;
const SVG_NS = "http://www.w3.org/2000/svg";

function parseSvg(svg: string): Element {
  const errors: string[] = [];
  const doc = new DOMParser({
    onError: (level, msg) => {
      if (level !== "warning") errors.push(msg);
    },
  }).parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  if (errors.length || !root || root.localName !== "svg") throw new Error(`invalid SVG: ${errors[0] ?? "no <svg> root"}`);
  return root;
}

function children(el: Element): Element[] {
  const out: Element[] = [];
  for (let n: Node | null = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 1) out.push(n as Element);
  return out;
}

function walk(el: Element, fn: (e: Element) => void) {
  fn(el);
  for (const c of children(el)) walk(c, fn);
}

/** Remove anything active or external; keep drawing primitives. */
function sanitizeEl(root: Element) {
  const toRemove: Element[] = [];
  walk(root, (e) => {
    const tag = e.localName?.toLowerCase();
    if (tag === "script" || tag === "foreignobject" || tag === "iframe") {
      toRemove.push(e);
      return;
    }
    for (const attr of Array.from(e.attributes ?? [])) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) e.removeAttribute(attr.name);
      if ((name === "href" || name === "xlink:href") && !/^#|^data:image\//.test(attr.value)) e.removeAttribute(attr.name);
    }
  });
  for (const e of toRemove) e.parentNode?.removeChild(e);
}

/** Validate + normalize one generated image to a 512×512 sanitized SVG. Throws if it is not a renderable SVG. */
export function normalizeSvg(svg: string): string {
  const start = svg.indexOf("<svg");
  const end = svg.lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new Error("output contains no <svg> element");
  const root = parseSvg(svg.slice(start, end + 6));
  sanitizeEl(root);
  if (!root.getAttribute("viewBox")) {
    const w = parseFloat(root.getAttribute("width") || "") || SIZE;
    const h = parseFloat(root.getAttribute("height") || "") || SIZE;
    root.setAttribute("viewBox", `0 0 ${w} ${h}`);
  }
  root.setAttribute("width", String(SIZE));
  root.setAttribute("height", String(SIZE));
  root.setAttribute("xmlns", SVG_NS);
  const out = new XMLSerializer().serializeToString(root);
  renderPng(out); // throws if resvg cannot render it
  return out;
}

export function renderPng(svg: string, width?: number): Buffer {
  const r = new Resvg(svg, { fitTo: width ? { mode: "width", value: width } : { mode: "original" }, background: "white" });
  return r.render().asPng();
}

/** Prefix all ids (and references to them) so several images can live in one document. */
function prefixIds(svg: string, prefix: string): string {
  const ids = new Set<string>();
  svg.replace(/\sid="([^"]+)"/g, (_, id) => (ids.add(id), ""));
  let out = svg;
  for (const id of ids) {
    const esc = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out
      .replace(new RegExp(`\\sid="${esc}"`, "g"), ` id="${prefix}${id}"`)
      .replace(new RegExp(`url\\(#${esc}\\)`, "g"), `url(#${prefix}${id})`)
      .replace(new RegExp(`href="#${esc}"`, "g"), `href="#${prefix}${id}"`);
  }
  return out;
}

function innerOf(root: Element): string {
  const s = new XMLSerializer();
  let out = "";
  for (let n: Node | null = root.firstChild; n; n = n.nextSibling) out += s.serializeToString(n);
  return out;
}

export interface Composite {
  svg: string; // r14
  mask: Region[]; // r15
  panels: { imageId: string; x: number; y: number }[];
  width: number;
  height: number;
}

/**
 * P2.3 tool_2 compose: (r3_1)* + (r10_1)* + (r12_1)* -> (r14_1: composite) + (r15_1: combined mask).
 * Selected images are tiled into one SVG, each inside <svg id="panel-<id>">, and their regions are
 * translated into composite coordinates. scope "whole" turns each panel into one full region.
 */
export function composeComposite(
  images: ImageItem[],
  selectedIds: string[],
  regions: Record<string, Region[]>,
  scope: "regions" | "whole",
): Composite {
  const sel = selectedIds.map((id) => {
    const img = images.find((i) => i.id === id);
    if (!img) throw new Error(`unknown image ${id}`);
    return img;
  });
  if (!sel.length) throw new Error("select at least one image");
  const cols = Math.min(sel.length, 3);
  const rows = Math.ceil(sel.length / cols);
  const width = cols * SIZE + (cols - 1) * GAP;
  const height = rows * SIZE + (rows - 1) * GAP;
  const panels: Composite["panels"] = [];
  const mask: Region[] = [];
  let body = "";
  sel.forEach((img, k) => {
    const x = (k % cols) * (SIZE + GAP);
    const y = Math.floor(k / cols) * (SIZE + GAP);
    panels.push({ imageId: img.id, x, y });
    const root = parseSvg(prefixIds(img.svg, `p${k}-`));
    const vb = root.getAttribute("viewBox") || `0 0 ${SIZE} ${SIZE}`;
    body += `<svg id="panel-${img.id}" x="${x}" y="${y}" width="${SIZE}" height="${SIZE}" viewBox="${vb}">${innerOf(root)}</svg>`;
    const rs = scope === "whole" || !(regions[img.id]?.length) ? [{ x: 0, y: 0, w: SIZE, h: SIZE }] : regions[img.id];
    for (const r of rs) mask.push({ x: x + r.x, y: y + r.y, w: r.w, h: r.h });
  });
  const svg = `<svg xmlns="${SVG_NS}" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
  return { svg, mask, panels, width, height };
}

/** Composite with the mask drawn on top — what the editor model looks at (the SVG it edits has no overlay). */
export function maskOverlaySvg(c: Composite): string {
  const rects = c.mask
    .map(
      (r, i) =>
        `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="rgba(255,0,80,0.12)" stroke="#ff0050" stroke-width="4" stroke-dasharray="14 8"/>` +
        `<text x="${r.x + 8}" y="${r.y + 26}" font-size="22" font-family="sans-serif" fill="#ff0050" font-weight="bold">R${i + 1}</text>`,
    )
    .join("");
  return c.svg.replace(/<\/svg>\s*$/, `${rects}</svg>`);
}

/** P2.5 tool_2 decompose: (r16_1: edited composite) -> (r17_1: panels)*. */
export function splitComposite(editedSvg: string, c: Composite): Record<string, string> {
  const start = editedSvg.indexOf("<svg");
  const end = editedSvg.lastIndexOf("</svg>");
  if (start < 0 || end < 0) throw new Error("edited composite contains no <svg>");
  const root = parseSvg(editedSvg.slice(start, end + 6));
  sanitizeEl(root);
  const out: Record<string, string> = {};
  for (const p of c.panels) {
    let found: Element | null = null;
    walk(root, (e) => {
      if (!found && e.getAttribute("id") === `panel-${p.imageId}`) found = e;
    });
    if (!found) throw new Error(`edited composite lost panel-${p.imageId}`);
    const el = found as Element;
    const vb = el.getAttribute("viewBox") || `0 0 ${SIZE} ${SIZE}`;
    out[p.imageId] = normalizeSvg(`<svg xmlns="${SVG_NS}" viewBox="${vb}">${innerOf(el)}</svg>`);
  }
  return out;
}

/** P2.6 tool_2 compose: (r17_1)* -> (r3_2)*. Replaces edited items, pushing the previous version to history. */
export function mergeIntoGallery(images: ImageItem[], panels: Record<string, string>): ImageItem[] {
  return images.map((img) =>
    panels[img.id] ? { ...img, svg: panels[img.id], versions: [...img.versions, img.svg] } : img,
  );
}
