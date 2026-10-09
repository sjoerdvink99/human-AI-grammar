import type { Grid, TextureFeatures } from "../../shared/types.ts";
import { TEXTURE_GRID_SIZE } from "../../shared/types.ts";
import { sampleCubicWrapped } from "../../shared/grid.ts";

/** texture_prompt / segment_prompt: a texture image plus what the tools and model need from it. */
export interface TextureImage {
  name: string;
  url: string;
  /** 128×128 RGBA pixels, used by tool_3 to colour the mesh */
  pixels: ImageData;
  features: TextureFeatures;
}

export const PIXEL_SIZE = 128;

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load image ${url}`));
    img.src = url;
  });
}

function draw(img: HTMLImageElement, size: number): { canvas: HTMLCanvasElement; data: ImageData } {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  // centre-crop to a square
  const s = Math.min(img.naturalWidth, img.naturalHeight);
  ctx.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
  return { canvas, data: ctx.getImageData(0, 0, size, size) };
}

export function luminanceGrid(img: HTMLImageElement, size: number): Grid {
  const { data } = draw(img, size);
  const out: number[] = [];
  for (let i = 0; i < size * size; i++) {
    const r = data.data[i * 4], g = data.data[i * 4 + 1], b = data.data[i * 4 + 2];
    out.push((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  }
  return { size, data: out };
}

export async function textureFromUrl(name: string, url: string): Promise<TextureImage> {
  const img = await loadImage(url);
  const { canvas, data } = draw(img, PIXEL_SIZE);
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < data.data.length; i += 4) { r += data.data[i]; g += data.data[i + 1]; b += data.data[i + 2]; }
  const n = data.data.length / 4;
  return {
    name,
    url,
    pixels: data,
    features: {
      name,
      lum: luminanceGrid(img, TEXTURE_GRID_SIZE),
      meanRgb: [r / n, g / n, b / n],
      imageDataUrl: canvas.toDataURL("image/png"),
    },
  };
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(file);
  });
}

/** Render a heightfield grid as a grayscale image (smoothly upsampled, tiled `tiles`×`tiles`). */
export function heightfieldToDataUrl(g: Grid, size = 128, tiles = 1): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = sampleCubicWrapped(g, ((x / size) * tiles * g.size) - 0.5, ((y / size) * tiles * g.size) - 0.5) * 255;
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL();
}
