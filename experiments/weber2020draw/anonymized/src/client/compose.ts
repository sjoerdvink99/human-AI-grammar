import type { Blend, Region } from "../shared/types.ts";
import { loadImage } from "./imaging.ts";

/**
 * [tool compose]: render (r4) + strokes (r5) + blend (r6) -> composite (r7).
 * Strokes are drawn with the blend opacity, scaled about the region centre.
 */
export async function composeImage(
  renderPng: string,
  strokesPng: string,
  blend: Blend,
  region: Region,
  width: number,
  height: number,
): Promise<string> {
  const [base, strokes] = await Promise.all([loadImage(renderPng), loadImage(strokesPng)]);
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(base, 0, 0, width, height);
  ctx.globalAlpha = blend.opacity;
  const cx = region.x + region.w / 2;
  const cy = region.y + region.h / 2;
  ctx.translate(cx, cy);
  ctx.scale(blend.scale, blend.scale);
  ctx.translate(-cx, -cy);
  ctx.drawImage(strokes, 0, 0, width, height);
  return c.toDataURL("image/png");
}
