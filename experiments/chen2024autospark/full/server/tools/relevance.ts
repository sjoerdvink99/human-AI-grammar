// tool_4: text-image relevance and heatmap computation (occlusion-based).
import fs from "node:fs";
import path from "node:path";
import { cosine } from "../../shared/axes.ts";
import type { ImageItem } from "../../shared/types.ts";
import { TMP_DIR, imageSize, readImageSvgOrDataUri, svgToPng } from "../store.ts";

export const GRID = 3;

/** P7 [tool_4 decompose]: inspected_design → masked_images (one grey patch per copy) + unmasked original */
export function tool4Decompose(img: ImageItem, grid = GRID): { originalPath: string; maskedPaths: string[] } {
  const { w, h } = imageSize(img);
  const href = readImageSvgOrDataUri(img);
  const wrap = (mask: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">` +
    `<rect width="${w}" height="${h}" fill="white"/><image href="${href}" xlink:href="${href}" x="0" y="0" width="${w}" height="${h}"/>${mask}</svg>`;
  const dir = fs.mkdtempSync(path.join(TMP_DIR, "mask-"));
  const originalPath = path.join(dir, "original.png");
  fs.writeFileSync(originalPath, svgToPng(wrap(""), 384));
  const maskedPaths: string[] = [];
  for (let r = 0; r < grid; r++)
    for (let c = 0; c < grid; c++) {
      const rect = `<rect x="${(c * w) / grid}" y="${(r * h) / grid}" width="${w / grid}" height="${h / grid}" fill="#7f7f7f"/>`;
      const p = path.join(dir, `mask-${r}-${c}.png`);
      fs.writeFileSync(p, svgToPng(wrap(rect), 384));
      maskedPaths.push(p);
    }
  return { originalPath, maskedPaths };
}

/**
 * P7 [tool_4 evaluate]: text_image_embeddings → patch_relevance.
 * A patch is relevant to the keyword when hiding it lowers the image–keyword similarity.
 */
export function tool4Evaluate(original: number[], masked: number[][], keyword: number[]): number[] {
  const base = cosine(original, keyword);
  const drops = masked.map((m) => Math.max(0, base - cosine(m, keyword)));
  const max = Math.max(...drops);
  return drops.map((d) => (max > 0 ? +(d / max).toFixed(3) : 0));
}

/** P7 [tool_4 translate]: patch_relevance → relevance_heatmap (SVG overlay, same viewBox as image) */
export function tool4Heatmap(rel: number[], w: number, h: number, grid = GRID): string {
  const color = (v: number) => {
    // blue (low) → yellow → red (high)
    const hue = 240 - 240 * v;
    return `hsl(${hue.toFixed(0)}, 90%, 50%)`;
  };
  const cells = rel
    .map((v, i) => {
      const r = Math.floor(i / grid),
        c = i % grid;
      return `<rect x="${(c * w) / grid}" y="${(r * h) / grid}" width="${w / grid}" height="${h / grid}" fill="${color(v)}" fill-opacity="${(0.15 + 0.5 * v).toFixed(2)}"/>`;
    })
    .join("");
  const blur = Math.min(w, h) / grid / 4;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet"><defs><filter id="b"><feGaussianBlur stdDeviation="${blur.toFixed(1)}"/></filter></defs><g filter="url(#b)">${cells}</g></svg>`;
}
