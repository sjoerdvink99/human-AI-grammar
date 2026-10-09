// Browser-only helpers: decode images into pixels, render the overlay (tool_2 translate r7* + r5 -> r8)
import type { CollectionImage, Overlay, PatchFeature, RegionSelection } from "../types.ts";
import { WORK_WIDTH, type Pixels } from "./features.ts";

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("could not decode image"));
    img.src = src;
  });
}

/** Decode to pixels at a fixed working width so patch features are comparable across images. */
export async function loadPixels(image: CollectionImage): Promise<Pixels> {
  const img = await loadImage(image.src);
  const width = WORK_WIDTH;
  const height = Math.max(16, Math.round((img.naturalHeight / img.naturalWidth) * WORK_WIDTH));
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
}

/** tool_2 translate: draw heat cells for scored patches and numbered boxes for regions. */
export async function renderOverlay(
  image: CollectionImage,
  patches: PatchFeature[],
  regions: RegionSelection[],
): Promise<Overlay> {
  const img = await loadImage(image.src);
  const W = Math.min(768, img.naturalWidth);
  const H = Math.round((img.naturalHeight / img.naturalWidth) * W);
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0, W, H);
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(0, 0, W, H);
  for (const p of patches) {
    const s = p.score ?? 0;
    if (s < 0.5) continue;
    ctx.fillStyle = `rgba(255, ${Math.round(200 * (1 - s))}, 0, ${0.15 + 0.45 * s})`;
    ctx.fillRect(p.x * W, p.y * H, p.w * W + 0.5, p.h * H + 0.5);
  }
  ctx.lineWidth = 2.5;
  ctx.font = "bold 16px system-ui, sans-serif";
  for (const r of regions) {
    ctx.strokeStyle = "#00e5ff";
    ctx.strokeRect(r.x * W, r.y * H, r.w * W, r.h * H);
    const label = String(r.index);
    const tw = ctx.measureText(label).width + 10;
    ctx.fillStyle = "#00e5ff";
    ctx.fillRect(r.x * W, Math.max(0, r.y * H - 20), tw, 20);
    ctx.fillStyle = "#000";
    ctx.fillText(label, r.x * W + 5, Math.max(15, r.y * H - 5));
  }
  return { imageId: image.id, src: c.toDataURL("image/png"), regions };
}

export async function fileToCollectionImage(file: File): Promise<CollectionImage> {
  const src = await new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result as string);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
  const img = await loadImage(src);
  return {
    id: `img_${crypto.randomUUID().slice(0, 8)}`,
    name: file.name,
    src,
    width: img.naturalWidth,
    height: img.naturalHeight,
  };
}
