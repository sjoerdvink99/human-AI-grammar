// Pure (DOM-free) image helpers shared by the browser and the tests.

/** Single-channel image with values in [0, 1]. */
export interface ImageGray {
  w: number;
  h: number;
  data: Float32Array;
}

/** RGB texture image (values in [0, 1]) with its luminance. */
export interface TextureImage {
  name: string;
  w: number;
  h: number;
  rgb: Float32Array; // length 3*w*h
  gray: ImageGray;
}

export function makeGray(w: number, h: number, fill = 0): ImageGray {
  const data = new Float32Array(w * h);
  if (fill) data.fill(fill);
  return { w, h, data };
}

export function luminance(rgb: Float32Array, w: number, h: number): ImageGray {
  const g = makeGray(w, h);
  for (let i = 0; i < w * h; i++) {
    g.data[i] = 0.2126 * rgb[3 * i] + 0.7152 * rgb[3 * i + 1] + 0.0722 * rgb[3 * i + 2];
  }
  return g;
}

/** Area-average resize (also used for upscaling with nearest fallback). */
export function resizeGray(img: ImageGray, w: number, h: number): ImageGray {
  const out = makeGray(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * img.w) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * img.w) / w));
      const y0 = Math.floor((y * img.h) / h);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * img.h) / h));
      let s = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy++) {
        for (let xx = x0; xx < x1; xx++) {
          s += img.data[yy * img.w + xx];
          n++;
        }
      }
      out.data[y * w + x] = s / n;
    }
  }
  return out;
}

/** Separable box blur with mirrored borders. */
export function boxBlur(img: ImageGray, r: number): ImageGray {
  if (r <= 0) return { w: img.w, h: img.h, data: img.data.slice() };
  const { w, h } = img;
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const mirror = (i: number, n: number) => {
    if (i < 0) i = -i - 1;
    if (i >= n) i = 2 * n - i - 1;
    return Math.min(n - 1, Math.max(0, i));
  };
  const k = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += img.data[y * w + mirror(x + d, w)];
      tmp[y * w + x] = s / k;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let d = -r; d <= r; d++) s += tmp[mirror(y + d, h) * w + x];
      out[y * w + x] = s / k;
    }
  }
  return { w, h, data: out };
}

export function gradientMagnitude(img: ImageGray): ImageGray {
  const { w, h } = img;
  const out = makeGray(w, h);
  const at = (x: number, y: number) =>
    img.data[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = at(x + 1, y) - at(x - 1, y);
      const gy = at(x, y + 1) - at(x, y - 1);
      out.data[y * w + x] = Math.hypot(gx, gy);
    }
  }
  return out;
}

export function localStd(img: ImageGray, r: number): ImageGray {
  const mean = boxBlur(img, r);
  const sq = { w: img.w, h: img.h, data: img.data.map((v) => v * v) };
  const meanSq = boxBlur(sq, r);
  const out = makeGray(img.w, img.h);
  for (let i = 0; i < out.data.length; i++) {
    out.data[i] = Math.sqrt(Math.max(0, meanSq.data[i] - mean.data[i] ** 2));
  }
  return out;
}

export function stats(data: Float32Array): { mean: number; std: number; min: number; max: number } {
  let s = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of data) {
    s += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const mean = s / data.length;
  let v2 = 0;
  for (const v of data) v2 += (v - mean) ** 2;
  return { mean, std: Math.sqrt(v2 / data.length), min, max };
}

/** Robust min–max normalisation to [0, 1] using the 2nd and 98th percentiles. */
export function normalizeRobust(data: Float32Array, lo = 0.02, hi = 0.98): Float32Array {
  const sorted = Float32Array.from(data).sort();
  const a = sorted[Math.floor(lo * (sorted.length - 1))];
  const b = sorted[Math.floor(hi * (sorted.length - 1))];
  const span = b - a || 1;
  const out = new Float32Array(data.length);
  for (let i = 0; i < data.length; i++) out[i] = Math.min(1, Math.max(0, (data[i] - a) / span));
  return out;
}

export function pearson(a: Float32Array, b: Float32Array): number {
  const sa = stats(a);
  const sb = stats(b);
  if (sa.std === 0 || sb.std === 0) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - sa.mean) * (b[i] - sb.mean);
  return s / (a.length * sa.std * sb.std);
}

/** Bilinear sample with mirrored tiling; u, v in texture units (1 = one image width). */
export function sampleMirrored(data: Float32Array, w: number, h: number, channels: number, u: number, v: number, out: number[]): void {
  const mirror = (t: number) => {
    let m = t % 2;
    if (m < 0) m += 2;
    return m > 1 ? 2 - m : m;
  };
  const x = mirror(u) * (w - 1);
  const y = mirror(v) * (h - 1);
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  for (let c = 0; c < channels; c++) {
    const a = data[(y0 * w + x0) * channels + c];
    const b = data[(y0 * w + x1) * channels + c];
    const cc = data[(y1 * w + x0) * channels + c];
    const d = data[(y1 * w + x1) * channels + c];
    out[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
  }
}
