// tool_1: image preprocessing, patch segmentation, and image retrieval.
import fs from "node:fs";
import path from "node:path";
import sharp, { type Sharp, type OverlayOptions } from "sharp";
import { DATA_DIR, IMAGES_DIR, MOSAIC_DIR, PATCHES_DIR } from "../paths.ts";
import type { ImageItem, LabeledPatch, Patch } from "../types.ts";

export const PATCH_GRID = 3; // 3×3 patches per image

/** images_1 + ground_truth_labels_1: data/images/<class>/<file>.png */
export function loadDataset(): ImageItem[] {
  if (!fs.existsSync(IMAGES_DIR)) return [];
  const items: ImageItem[] = [];
  for (const cls of fs.readdirSync(IMAGES_DIR).sort()) {
    const dir = path.join(IMAGES_DIR, cls);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir).sort()) {
      if (!/\.(png|jpe?g|webp)$/i.test(f)) continue;
      items.push({ id: `${cls}/${f.replace(/\.[^.]+$/, "")}`, file: path.relative(DATA_DIR, path.join(dir, f)), gt: cls });
    }
  }
  return items;
}

/** [tool_1 decompose]: cut every image into a PATCH_GRID × PATCH_GRID grid of patches. */
export async function decomposePatches(images: ImageItem[]): Promise<Patch[]> {
  fs.mkdirSync(PATCHES_DIR, { recursive: true });
  const patches: Patch[] = [];
  for (const img of images) {
    const abs = path.join(DATA_DIR, img.file);
    const meta = await sharp(abs).metadata();
    const W = meta.width!, H = meta.height!;
    const pw = Math.floor(W / PATCH_GRID), ph = Math.floor(H / PATCH_GRID);
    for (let r = 0; r < PATCH_GRID; r++) {
      for (let c = 0; c < PATCH_GRID; c++) {
        const id = `${img.id.replace(/\//g, "__")}_r${r}c${c}`;
        const out = path.join(PATCHES_DIR, id + ".png");
        if (!fs.existsSync(out)) {
          await sharp(abs).extract({ left: c * pw, top: r * ph, width: pw, height: ph }).png().toFile(out);
        }
        patches.push({ id, imageId: img.id, file: path.relative(DATA_DIR, out), row: r, col: c });
      }
    }
  }
  return patches;
}

/** Crop a labeled patch to the user's rectangle (fractions of the patch). Returns an absolute path. */
export async function cropPatch(patch: Patch, crop: NonNullable<LabeledPatch["crop"]>): Promise<string> {
  const abs = path.join(DATA_DIR, patch.file);
  const meta = await sharp(abs).metadata();
  const W = meta.width!, H = meta.height!;
  const left = Math.max(0, Math.round(crop.x * W));
  const top = Math.max(0, Math.round(crop.y * H));
  const width = Math.max(4, Math.min(W - left, Math.round(crop.w * W)));
  const height = Math.max(4, Math.min(H - top, Math.round(crop.h * H)));
  const out = path.join(PATCHES_DIR, "crops", `${patch.id}_${left}_${top}_${width}_${height}.png`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (!fs.existsSync(out)) await sharp(abs).extract({ left, top, width, height }).resize(W, H).png().toFile(out);
  return out;
}

/**
 * Build a numbered contact sheet so that one model call can look at many items.
 * Each cell is `cell` px, with its 1-based index printed in a white tag in the top-left corner.
 */
export async function buildMosaic(files: string[], cols: number, cell: number, name: string): Promise<string> {
  fs.mkdirSync(MOSAIC_DIR, { recursive: true });
  const rows = Math.ceil(files.length / cols);
  const gap = 6;
  const W = cols * (cell + gap) + gap, H = rows * (cell + gap) + gap;
  const composites: OverlayOptions[] = [];
  for (let i = 0; i < files.length; i++) {
    const x = gap + (i % cols) * (cell + gap), y = gap + Math.floor(i / cols) * (cell + gap);
    const buf = await sharp(files[i]).resize(cell, cell, { fit: "fill", kernel: "nearest" }).png().toBuffer();
    composites.push({ input: buf, left: x, top: y });
    const tag = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="18"><rect width="30" height="18" fill="white" stroke="black"/><text x="15" y="14" font-size="13" font-family="Arial" font-weight="bold" text-anchor="middle" fill="black">${i + 1}</text></svg>`;
    composites.push({ input: Buffer.from(tag), left: x, top: y });
  }
  const out = path.join(MOSAIC_DIR, name + ".png");
  await sharp({ create: { width: W, height: H, channels: 3, background: "#808080" } }).composite(composites).png().toFile(out);
  return out;
}

/** [tool_1 extract]: retrieve the original images that the given patches were cut from. */
export function imagesOfPatches(patchIds: string[], patches: Patch[]): string[] {
  const byId = new Map(patches.map((p) => [p.id, p]));
  const seen = new Set<string>();
  for (const id of patchIds) {
    const p = byId.get(id);
    if (p) seen.add(p.imageId);
  }
  return [...seen];
}
