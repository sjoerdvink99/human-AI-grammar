// tool_3 extract: cross-attention-based explanation.
// For each prompt token, every annotated element of the generated image is repainted with that token's
// cross-attention weight as a grey level on a black background and composited with `lighten`, so each pixel of
// the GRID×GRID map holds the strongest weight among the elements covering it. Opacity, filters and masks are
// removed: generated SVGs use translucent textures and glows that would otherwise hide whole regions.
import { GRID } from "../../shared/types";
import type { CrossAttention } from "../../shared/crossAttention";
import { parseAttnValue } from "../../shared/crossAttention";
import { svgUrl } from "./api";

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "polygon", "polyline", "line", "text", "use"]);

export interface Tool3Output {
  attentionMaps: number[][];
  tokenSaliency: number[];
}

function effectivePaint(el: Element, prop: "fill" | "stroke"): string | null {
  for (let e: Element | null = el; e && e.tagName.toLowerCase() !== "svg"; e = e.parentElement) {
    const style = e.getAttribute("style") ?? "";
    const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`).exec(style);
    if (m) return m[1].trim();
    const a = e.getAttribute(prop);
    if (a) return a.trim();
  }
  return null;
}

function attentionOf(el: Element, nTokens: number): Record<number, number> | null {
  for (let e: Element | null = el; e && e.tagName.toLowerCase() !== "svg"; e = e.parentElement) {
    const v = e.getAttribute("data-attn");
    if (v !== null) return parseAttnValue(v, nTokens);
  }
  return null;
}

/** Build the per-token grey-level SVG. */
export function tokenMaskSvg(svg: string, token: number, nTokens: number, maxWeight: number): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  root.querySelectorAll("style, script, foreignObject, filter, mask, image").forEach((n) => n.remove());
  const all = Array.from(root.querySelectorAll("*"));
  // decide paint for every shape before mutating ancestors
  const plan = all
    .filter((el) => SHAPES.has(el.tagName.toLowerCase()) && !el.closest("defs, clipPath, pattern, marker, symbol"))
    .map((el) => {
      const fill = effectivePaint(el, "fill");
      const stroke = effectivePaint(el, "stroke");
      const attn = attentionOf(el, nTokens);
      const w = attn?.[token] ?? 0;
      const g = Math.round(255 * Math.min(1, w / maxWeight));
      // Unannotated elements (glows, textures, overlays) carry no attention and are not allowed to occlude:
      // repainting e.g. a mostly transparent full-canvas gradient as opaque black would hide everything.
      const drawn = attn !== null;
      return {
        el,
        hasFill: drawn && fill !== "none",
        hasStroke: drawn && !!stroke && stroke !== "none",
        grey: `rgb(${g},${g},${g})`,
      };
    });
  const STRIP = /(^|;)\s*(fill|stroke|opacity|fill-opacity|stroke-opacity|filter|mask|mix-blend-mode)\s*:[^;]*/g;
  for (const el of all) {
    for (const a of ["filter", "mask", "opacity", "fill-opacity", "stroke-opacity"]) el.removeAttribute(a);
    if (el.closest("defs, clipPath, pattern, marker, symbol")) continue;
    const style = (el.getAttribute("style") ?? "").replace(STRIP, "");
    el.setAttribute("style", `${style};mix-blend-mode:lighten`);
  }
  for (const p of plan) {
    p.el.setAttribute(
      "style",
      `${p.el.getAttribute("style")};fill:${p.hasFill ? p.grey : "none"};stroke:${p.hasStroke ? p.grey : "none"}`,
    );
  }
  const bg = doc.createElementNS("http://www.w3.org/2000/svg", "rect");
  bg.setAttribute("x", "-10000");
  bg.setAttribute("y", "-10000");
  bg.setAttribute("width", "20000");
  bg.setAttribute("height", "20000");
  bg.setAttribute("fill", "black");
  root.insertBefore(bg, root.firstChild);
  return new XMLSerializer().serializeToString(doc);
}

function rasterize(svg: string, size: number): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      c.width = size;
      c.height = size;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, size, size);
      const d = ctx.getImageData(0, 0, size, size).data;
      const out = new Array(size * size);
      for (let i = 0; i < size * size; i++) out[i] = Math.round((d[i * 4] / 255) * 1000) / 1000;
      resolve(out);
    };
    img.onerror = () => reject(new Error("could not rasterize image for attention maps"));
    img.src = svgUrl(svg);
  });
}

export async function tool3Extract(svg: string, crossAttention: CrossAttention): Promise<Tool3Output> {
  const n = crossAttention.tokens.length;
  const maxWeight = Math.max(1e-6, ...crossAttention.elements.flatMap((e) => Object.values(e.weights)));
  const used = new Set(crossAttention.elements.flatMap((e) => Object.keys(e.weights).map(Number)));
  const attentionMaps: number[][] = [];
  for (let t = 0; t < n; t++) {
    attentionMaps.push(used.has(t) ? await rasterize(tokenMaskSvg(svg, t, n, maxWeight), GRID) : new Array(GRID * GRID).fill(0));
  }
  const sums = attentionMaps.map((m) => m.reduce((a, b) => a + b, 0));
  const total = sums.reduce((a, b) => a + b, 0) || 1;
  return { attentionMaps, tokenSaliency: sums.map((s) => s / total) };
}

/** tool_1 extract (process 6): the attention map of one token, normalized for display. */
export function selectAttentionMap(maps: number[][], token: number): number[] | null {
  const m = maps[token];
  if (!m) return null;
  const max = Math.max(...m);
  return max > 0 ? m.map((v) => v / max) : m;
}
