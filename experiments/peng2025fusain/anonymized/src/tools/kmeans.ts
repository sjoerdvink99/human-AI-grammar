/** Deterministic k-means on RGB pixels (pure, unit-tested). */

export type RGB = [number, number, number];

export function kmeans(pixels: RGB[], k: number, iterations = 12): { centers: RGB[]; assign: Uint8Array } {
  const n = pixels.length;
  const assign = new Uint8Array(n);
  if (n === 0) return { centers: [], assign };
  k = Math.max(1, Math.min(k, n));
  // deterministic init: spread over luminance-sorted pixels
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => lum(pixels[a]) - lum(pixels[b]));
  let centers: RGB[] = Array.from({ length: k }, (_, j) => [...pixels[order[Math.floor(((j + 0.5) / k) * n)]]] as RGB);
  for (let it = 0; it < iterations; it++) {
    for (let i = 0; i < n; i++) {
      let best = 0;
      let bestD = Infinity;
      for (let j = 0; j < k; j++) {
        const d = dist2(pixels[i], centers[j]);
        if (d < bestD) {
          bestD = d;
          best = j;
        }
      }
      assign[i] = best;
    }
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      const s = sums[assign[i]];
      s[0] += pixels[i][0];
      s[1] += pixels[i][1];
      s[2] += pixels[i][2];
      s[3]++;
    }
    centers = sums.map((s, j) => (s[3] ? [s[0] / s[3], s[1] / s[3], s[2] / s[3]] : centers[j]) as RGB);
  }
  return { centers, assign };
}

export const lum = (p: RGB) => 0.299 * p[0] + 0.587 * p[1] + 0.114 * p[2];
const dist2 = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** 3x3 majority filter on a label grid, removing speckle. */
export function majority(labels: Uint8Array, w: number, h: number, k: number): Uint8Array {
  const out = new Uint8Array(labels.length);
  const counts = new Uint16Array(k);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      counts.fill(0);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx,
            yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) counts[labels[yy * w + xx]]++;
        }
      let best = labels[y * w + x];
      for (let j = 0; j < k; j++) if (counts[j] > counts[best]) best = j;
      out[y * w + x] = best;
    }
  return out;
}
