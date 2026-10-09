// tool_1 translate: physical_model (spatial) → captured_image (visual).
// Renders the board top-down like an overhead camera; also accepts a photo of a real model.
import { BACKGROUND_RGB, CATEGORY_COLORS, rgbCss } from "../domain/materials";
import type { CapturedImage, PhysicalModel } from "../domain/types";
import { CELL_PX, IMAGE_H, IMAGE_W } from "../domain/types";
import { extractColorMasks, type MaskExtraction } from "./masks";

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = IMAGE_W;
  c.height = IMAGE_H;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D not available");
  return [c, ctx];
}

export function captureBoard(model: PhysicalModel): CapturedImage {
  const [c, ctx] = canvas();
  ctx.fillStyle = rgbCss(BACKGROUND_RGB);
  ctx.fillRect(0, 0, IMAGE_W, IMAGE_H);
  for (const b of model.blocks) {
    const [r, g, bl] = CATEGORY_COLORS[b.category];
    const x = b.col * CELL_PX + 2, y = b.row * CELL_PX + 2;
    const w = b.w * CELL_PX - 4, h = b.h * CELL_PX - 4;
    ctx.fillStyle = `rgb(${r},${g},${bl})`;
    ctx.fillRect(x, y, w, h);
    // slight top-light bevel, like a real block under a lamp
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    ctx.fillRect(x, y, w, 5);
    ctx.fillStyle = "rgba(0,0,0,0.12)";
    ctx.fillRect(x, y + h - 5, w, 5);
  }
  return { version: model.version, dataUrl: c.toDataURL("image/png"), source: "board" };
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load image"));
    img.src = src;
  });
}

/** Photo of a real block model → captured image, cropped to cover the 3:2 canvas. */
export async function capturePhoto(file: File, version: number): Promise<CapturedImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const [c, ctx] = canvas();
    const scale = Math.max(IMAGE_W / img.width, IMAGE_H / img.height);
    const w = img.width * scale, h = img.height * scale;
    ctx.drawImage(img, (IMAGE_W - w) / 2, (IMAGE_H - h) / 2, w, h);
    return { version, dataUrl: c.toDataURL("image/png"), source: "photo" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Reads pixels of a captured image and runs the colour-mask extraction. */
export async function masksFromCapture(capture: CapturedImage): Promise<MaskExtraction> {
  const img = await loadImage(capture.dataUrl);
  const [, ctx] = canvas();
  ctx.drawImage(img, 0, 0, IMAGE_W, IMAGE_H);
  const { data } = ctx.getImageData(0, 0, IMAGE_W, IMAGE_H);
  return extractColorMasks(data, IMAGE_W, IMAGE_H);
}
