// tool_2 translate: gaze_samples → heatmap_1 (artifact visual).
// The heatmap is the photo with a gaussian gaze-density overlay, exported as a PNG data URL
// so that it can be shown to the user and passed to model_1.

import type { GazeSample, Photo } from '../types';

/** Gaze density on a w×h grid, normalized to max 1. Each sample is weighted by its time step. */
export function densityGrid(samples: GazeSample[], w: number, h: number, sigma = 0.04): Float32Array {
  const grid = new Float32Array(w * h);
  const sx = sigma * w;
  const sy = sigma * w; // isotropic in pixels
  const rx = Math.ceil(sx * 3);
  const ry = Math.ceil(sy * 3);
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.x < 0 || s.x > 1 || s.y < 0 || s.y > 1) continue;
    const dt = i + 1 < samples.length ? Math.min(samples[i + 1].t - s.t, 100) : 33;
    const cx = s.x * (w - 1);
    const cy = s.y * (h - 1);
    for (let y = Math.max(0, Math.floor(cy - ry)); y <= Math.min(h - 1, Math.ceil(cy + ry)); y++) {
      for (let x = Math.max(0, Math.floor(cx - rx)); x <= Math.min(w - 1, Math.ceil(cx + rx)); x++) {
        grid[y * w + x] += dt * Math.exp(-((x - cx) ** 2) / (2 * sx * sx) - (y - cy) ** 2 / (2 * sy * sy));
      }
    }
  }
  let max = 0;
  for (const v of grid) max = Math.max(max, v);
  if (max > 0) for (let i = 0; i < grid.length; i++) grid[i] /= max;
  return grid;
}

/** Map density 0..1 to RGBA: transparent → blue → green → yellow → red. */
export function colormap(v: number): [number, number, number, number] {
  if (v < 0.05) return [0, 0, 0, 0];
  const stops: [number, number, number, number][] = [
    [0.05, 0, 0, 255],
    [0.35, 0, 200, 80],
    [0.65, 255, 230, 0],
    [1.0, 255, 0, 0],
  ];
  let k = 0;
  while (k < stops.length - 2 && v > stops[k + 1][0]) k++;
  const [a, b] = [stops[k], stops[k + 1]];
  const f = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
  const lerp = (i: number) => Math.round(a[i] + (b[i] - a[i]) * f);
  return [lerp(1), lerp(2), lerp(3), Math.round(90 + 110 * v)];
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export async function renderHeatmap(photo: Photo, samples: GazeSample[], maxSide = 1024): Promise<string> {
  const img = await loadImage(photo.dataUrl);
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  // dim the photo slightly so the overlay reads clearly
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 0, w, h);

  const gw = Math.max(32, Math.round(w / 4));
  const gh = Math.max(32, Math.round(h / 4));
  const grid = densityGrid(samples, gw, gh);
  const overlay = document.createElement('canvas');
  overlay.width = gw;
  overlay.height = gh;
  const octx = overlay.getContext('2d')!;
  const data = octx.createImageData(gw, gh);
  for (let i = 0; i < grid.length; i++) {
    const [r, g, b, a] = colormap(grid[i]);
    data.data.set([r, g, b, a], i * 4);
  }
  octx.putImageData(data, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(overlay, 0, 0, w, h);
  return canvas.toDataURL('image/png');
}
