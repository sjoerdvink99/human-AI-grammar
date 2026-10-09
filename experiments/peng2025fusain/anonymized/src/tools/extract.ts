/**
 * [tool_1 extract] for P2 (r4 -> r5) and P4 (r9 -> r10):
 * cut the selected rectangle out of a reference image at full resolution.
 */
import { loadImage, makeCanvas, type Rect } from "./raster";

/** rect is in the image's natural pixel coordinates */
export async function cropRegion(src: string, rect: Rect): Promise<{ dataUrl: string; w: number; h: number }> {
  const img = await loadImage(src);
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const w = Math.max(1, Math.min(img.naturalWidth - x, Math.round(rect.w)));
  const h = Math.max(1, Math.min(img.naturalHeight - y, Math.round(rect.h)));
  const { c, ctx } = makeCanvas(w, h);
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  return { dataUrl: c.toDataURL("image/png"), w, h };
}
