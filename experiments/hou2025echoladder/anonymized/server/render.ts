import { Resvg } from "@resvg/resvg-js";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { renderAssetSvg, renderSceneSvg } from "../shared/svg";
import type { Asset, Scene } from "../shared/types";

// tool translate: spatial → visual. Deterministic SVG → PNG rasterisation.

export const RENDER_DIR = path.resolve("data/renders");
mkdirSync(RENDER_DIR, { recursive: true });

function toPng(svg: string): Buffer {
  return new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: "Helvetica" } }).render().asPng();
}

/** r1 → r2: asset thumbnail. Returns absolute path. Cached by asset id. */
export function renderAssetPng(asset: Asset): string {
  const file = path.join(RENDER_DIR, `asset-${asset.id}.png`);
  if (!existsSync(file)) writeFileSync(file, toPng(renderAssetSvg(asset)));
  return file;
}

/** r4 → r7, r9 → r10, r4+r16 → r7_2: room render. Returns { file, url }. */
export function renderScenePng(scene: Scene, name: string, title?: string): { file: string; url: string } {
  const fname = `${name}-${Date.now().toString(36)}.png`;
  const file = path.join(RENDER_DIR, fname);
  writeFileSync(file, toPng(renderSceneSvg(scene, { tags: true, title })));
  return { file, url: `/api/renders/${fname}` };
}
