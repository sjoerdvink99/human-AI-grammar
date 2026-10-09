/**
 * [tool_1 translate]
 *  P8:  r17 (rectangle selection on canvas) -> r18 (mask: rect + mask image)
 *  P10: r19 (selected rendering, SVG) -> r3_2 (canvas with the rendering as a layer)
 */
import { CANVAS_H, CANVAS_W, uid, type Canvas, type Layer, type Rendering } from "../state";
import { loadImage, makeCanvas, toPng, type Rect } from "./raster";

export interface Mask {
  rect: Rect;
  mask: string;
}

export function clampRect(r: Rect): Rect {
  const x = Math.max(0, Math.min(CANVAS_W, r.x));
  const y = Math.max(0, Math.min(CANVAS_H, r.y));
  return { x, y, w: Math.max(0, Math.min(CANVAS_W - x, r.w)), h: Math.max(0, Math.min(CANVAS_H - y, r.h)) };
}

export function rectToMask(sel: Rect): Mask {
  const rect = clampRect(sel);
  const { c, ctx } = makeCanvas(CANVAS_W, CANVAS_H);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.fillStyle = "#fff";
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
  return { rect, mask: toPng(c) };
}

export const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;

/** Rasterise a rendering to PNG and add it as the top layer of the canvas. */
export async function renderingToCanvas(r: Rendering, canvas: Canvas): Promise<{ canvas: Canvas; layer: Layer }> {
  if (!r.svg) throw new Error("rendering has no image");
  const img = await loadImage(svgDataUrl(r.svg));
  const { c, ctx } = makeCanvas(CANVAS_W, CANVAS_H);
  ctx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
  const layer: Layer = {
    id: uid("layer"),
    kind: "rendering",
    name: `rendering ${r.version}`,
    src: toPng(c),
    x: 0,
    y: 0,
    w: CANVAS_W,
    h: CANVAS_H,
    opacity: 1,
    visible: true,
  };
  return { canvas: { layers: [...canvas.layers, layer] }, layer };
}
