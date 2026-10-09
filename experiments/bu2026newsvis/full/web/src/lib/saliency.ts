// model_3: saliency detection. Default implementation is frequency-tuned saliency (Achanta et al. 2009):
// distance in Lab colour space between each blurred pixel and the image mean. computeSaliency() is the swap point
// for a learned saliency model.

export interface SaliencyMap {
  w: number;
  h: number;
  data: Float32Array; // normalised 0..1
}

const MAX_W = 160;

function toLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const R = lin(r), G = lin(g), B = lin(b);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047);
  const Y = f(R * 0.2126 + G * 0.7152 + B * 0.0722);
  const Z = f((R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}

export function computeSaliency(source: CanvasImageSource, srcW: number, srcH: number): SaliencyMap {
  const w = Math.min(MAX_W, srcW);
  const h = Math.max(1, Math.round((srcH / srcW) * w));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.filter = 'blur(1px)';
  ctx.drawImage(source, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const lab = new Float32Array(w * h * 3);
  const mean = [0, 0, 0];
  for (let i = 0; i < w * h; i++) {
    const [L, A, B] = toLab(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    lab[i * 3] = L; lab[i * 3 + 1] = A; lab[i * 3 + 2] = B;
    mean[0] += L; mean[1] += A; mean[2] += B;
  }
  mean.forEach((_, k) => (mean[k] /= w * h));
  const data = new Float32Array(w * h);
  let max = 1e-6;
  for (let i = 0; i < w * h; i++) {
    const d = Math.hypot(lab[i * 3] - mean[0], lab[i * 3 + 1] - mean[1], lab[i * 3 + 2] - mean[2]);
    data[i] = d;
    if (d > max) max = d;
  }
  for (let i = 0; i < data.length; i++) data[i] /= max;
  return { w, h, data };
}

/** Renders a saliency map as a heatmap data URL (for showing saliency_maps / chart_saliency). */
export function saliencyToDataUrl(m: SaliencyMap): string {
  const c = document.createElement('canvas');
  c.width = m.w;
  c.height = m.h;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(m.w, m.h);
  for (let i = 0; i < m.data.length; i++) {
    const v = m.data[i];
    img.data[i * 4] = 255 * Math.min(1, v * 1.8);
    img.data[i * 4 + 1] = 255 * Math.max(0, v * 1.8 - 0.8);
    img.data[i * 4 + 2] = 60 * (1 - v);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

/** Mean saliency inside a rectangle given in normalised (0..1) coordinates. */
export function saliencyIn(m: SaliencyMap, x: number, y: number, w: number, h: number): number {
  const x1 = Math.max(0, Math.floor(x * m.w)), x2 = Math.min(m.w, Math.ceil((x + w) * m.w));
  const y1 = Math.max(0, Math.floor(y * m.h)), y2 = Math.min(m.h, Math.ceil((y + h) * m.h));
  let s = 0, n = 0;
  for (let j = y1; j < y2; j++) for (let i = x1; i < x2; i++) (s += m.data[j * m.w + i]), n++;
  return n ? s / n : 0;
}
