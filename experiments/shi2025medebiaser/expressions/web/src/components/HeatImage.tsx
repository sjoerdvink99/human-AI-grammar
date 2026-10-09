// Renders an image with an optional heatmap overlay (heatmaps_1, attention_comparisons_1) and mask outline.
import { useEffect, useRef } from 'react';
import { IMAGE_SIZE } from '../../../shared/types.ts';
import { decodeMask, gridToPixels } from '../../../shared/translate.ts';
import { imageUrl } from '../api.ts';

const cache = new Map<string, Promise<HTMLImageElement>>();
export function loadImage(id: string): Promise<HTMLImageElement> {
  let p = cache.get(id);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = imageUrl(id);
    });
    cache.set(id, p);
  }
  return p;
}
export function clearImageCache() {
  cache.clear();
}

/** Diverging colour: positive evidence warm (red/orange), negative cool (blue). */
export function heatColor(v: number): [number, number, number, number] {
  const a = Math.min(1, Math.abs(v));
  if (v >= 0) return [255, Math.round(200 - 160 * a), 0, Math.round(200 * a)];
  return [30, 90, 255, Math.round(140 * a)];
}

export function drawHeat(ctx: CanvasRenderingContext2D, grid: number[], size: number, showNegative: boolean, scale?: number) {
  const px = gridToPixels(grid);
  let max = scale ?? 0;
  if (!scale) for (const v of px) max = Math.max(max, Math.abs(v));
  if (max <= 1e-9) return;
  const off = document.createElement('canvas');
  off.width = off.height = IMAGE_SIZE;
  const octx = off.getContext('2d')!;
  const data = octx.createImageData(IMAGE_SIZE, IMAGE_SIZE);
  for (let i = 0; i < px.length; i++) {
    const v = px[i] / max;
    if (v < 0 && !showNegative) continue;
    const [r, g, b, a] = heatColor(v);
    data.data.set([r, g, b, a], i * 4);
  }
  octx.putImageData(data, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(off, 0, 0, size, size);
}

export function drawMaskOutline(ctx: CanvasRenderingContext2D, mask: Uint8Array, size: number, color = '#00e08a') {
  const s = size / IMAGE_SIZE;
  ctx.fillStyle = color;
  for (let y = 0; y < IMAGE_SIZE; y++)
    for (let x = 0; x < IMAGE_SIZE; x++) {
      if (!mask[y * IMAGE_SIZE + x]) continue;
      const edge =
        x === 0 || y === 0 || x === IMAGE_SIZE - 1 || y === IMAGE_SIZE - 1 ||
        !mask[y * IMAGE_SIZE + x - 1] || !mask[y * IMAGE_SIZE + x + 1] || !mask[(y - 1) * IMAGE_SIZE + x] || !mask[(y + 1) * IMAGE_SIZE + x];
      if (edge) ctx.fillRect(x * s, y * s, Math.max(1, s), Math.max(1, s));
    }
}

export function HeatImage(props: {
  imageId: string;
  grid?: number[] | null;
  mask?: string | null;
  size?: number;
  showNegative?: boolean;
  scale?: number;
  title?: string;
}) {
  const { imageId, grid, mask, size = 128, showNegative = false, scale, title } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let alive = true;
    loadImage(imageId).then((img) => {
      const ctx = ref.current?.getContext('2d');
      if (!alive || !ctx) return;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(img, 0, 0, size, size);
      if (grid) drawHeat(ctx, grid, size, showNegative, scale);
      if (mask) drawMaskOutline(ctx, decodeMask(mask), size);
    });
    return () => {
      alive = false;
    };
  }, [imageId, grid, mask, size, showNegative, scale]);
  return <canvas ref={ref} width={size} height={size} className="heat-image" title={title ?? imageId} />;
}
