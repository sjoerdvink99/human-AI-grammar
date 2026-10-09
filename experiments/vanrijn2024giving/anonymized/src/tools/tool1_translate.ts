// Process 1, tool_1 translate: r1 image -> r4 numeric feature vector.
// Deterministic pixel statistics computed on a downscaled canvas copy of the image.
import type { Features } from '../../shared/types.ts';

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('could not load ' + url));
    img.src = url;
  });
}

export function featuresFromPixels(itemId: string, data: Uint8ClampedArray, w: number, h: number): Features {
  const n = w * h;
  const lum = new Float32Array(n);
  let sumL = 0, sumS = 0, warm = 0, hx = 0, hy = 0;
  for (let i = 0; i < n; i++) {
    const r = data[i * 4] / 255, g = data[i * 4 + 1] / 255, b = data[i * 4 + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lum[i] = l;
    sumL += l;
    const s = mx === 0 ? 0 : (mx - mn) / mx;
    sumS += s;
    warm += r - b;
    if (mx > mn) {
      let hue = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn);
      hue = (hue * 60 + 360) % 360;
      hx += Math.cos((hue * Math.PI) / 180) * s;
      hy += Math.sin((hue * Math.PI) / 180) * s;
    }
  }
  const mean = sumL / n;
  let v = 0;
  for (let i = 0; i < n; i++) v += (lum[i] - mean) ** 2;
  let edges = 0;
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x;
      if (Math.abs(lum[i] - lum[i + 1]) + Math.abs(lum[i] - lum[i + w]) > 0.12) edges++;
    }
  const r3 = (x: number) => Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000;
  return {
    itemId,
    brightness: r3(mean),
    saturation: r3(sumS / n),
    warmth: r3(0.5 + warm / n / 2),
    contrast: r3(Math.sqrt(v / n) * 2),
    complexity: r3((edges / ((w - 1) * (h - 1))) * 3),
    hue: r3(((Math.atan2(hy, hx) * 180) / Math.PI + 360) % 360 / 360),
  };
}

export async function extractImageFeatures(itemId: string, url: string): Promise<Features> {
  const img = await loadImage(url);
  const w = 96, h = Math.max(1, Math.round((96 * (img.naturalHeight || 72)) / (img.naturalWidth || 96)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0, w, h);
  return featuresFromPixels(itemId, ctx.getImageData(0, 0, w, h).data, w, h);
}
