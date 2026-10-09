// Browser image helpers (canvas based).
import type { Mask } from './segment';

export const MAX_SIDE = 768;

export interface Photo {
  dataUrl: string; // PNG
  width: number;
  height: number;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load image'));
    img.src = src;
  });
}

/** Normalize any image source to a PNG no larger than MAX_SIDE. */
export async function toPhoto(source: CanvasImageSource & { width: number; height: number } | string): Promise<Photo> {
  const img = typeof source === 'string' ? await loadImage(source) : source;
  const w0 = 'videoWidth' in img && img.videoWidth ? img.videoWidth : img.width;
  const h0 = 'videoHeight' in img && img.videoHeight ? img.videoHeight : img.height;
  const scale = Math.min(1, MAX_SIDE / Math.max(w0, h0));
  const width = Math.round(w0 * scale);
  const height = Math.round(h0 * scale);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  c.getContext('2d')!.drawImage(img, 0, 0, width, height);
  return { dataUrl: c.toDataURL('image/png'), width, height };
}

export async function getPixels(photo: Photo): Promise<Uint8ClampedArray> {
  const img = await loadImage(photo.dataUrl);
  const c = document.createElement('canvas');
  c.width = photo.width;
  c.height = photo.height;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, photo.width, photo.height).data;
}

/** White opaque where the mask is set, transparent elsewhere (optionally tinted for display). */
export function maskToPng(mask: Mask, rgb: [number, number, number] = [255, 255, 255], alpha = 255): string {
  const c = document.createElement('canvas');
  c.width = mask.width;
  c.height = mask.height;
  const ctx = c.getContext('2d')!;
  const data = ctx.createImageData(mask.width, mask.height);
  for (let i = 0; i < mask.bits.length; i++) {
    if (!mask.bits[i]) continue;
    data.data[i * 4] = rgb[0];
    data.data[i * 4 + 1] = rgb[1];
    data.data[i * 4 + 2] = rgb[2];
    data.data[i * 4 + 3] = alpha;
  }
  ctx.putImageData(data, 0, 0);
  return c.toDataURL('image/png');
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
