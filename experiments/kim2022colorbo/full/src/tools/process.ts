// tool_2 modify: capture_1 -> processed_image_1 (cropped, rectified, illumination-normalised, denoised).
import { createImage, type RGBAImage } from '../image';

export const PROCESSED_SIZE = 600;
type Pt = [number, number];

const lumaAt = (d: Uint8ClampedArray, i: number) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

export function otsu(values: Float32Array): number {
  const hist = new Array(256).fill(0);
  for (const v of values) hist[Math.max(0, Math.min(255, v | 0))]++;
  const total = values.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, best = 0, thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB, mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) { best = between; thr = t; }
  }
  return thr;
}

/** Finds the four corners of the bright sheet of paper (largest bright component). */
export function findPaperCorners(img: RGBAImage): [Pt, Pt, Pt, Pt] {
  const { width: W, height: H, data } = img;
  const L = new Float32Array(W * H);
  for (let p = 0; p < W * H; p++) L[p] = lumaAt(data, p * 4);
  const thr = otsu(L);
  const bright = new Uint8Array(W * H);
  for (let p = 0; p < W * H; p++) bright[p] = L[p] > thr ? 1 : 0;
  // largest 4-connected bright component
  const label = new Int32Array(W * H);
  let bestLabel = 0, bestSize = 0, next = 0;
  for (let p0 = 0; p0 < W * H; p0++) {
    if (!bright[p0] || label[p0]) continue;
    next++;
    let size = 0;
    const stack = [p0];
    label[p0] = next;
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % W;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
        if (q >= 0 && q < W * H && bright[q] && !label[q]) { label[q] = next; stack.push(q); }
      }
    }
    if (size > bestSize) { bestSize = size; bestLabel = next; }
  }
  let tl: Pt = [0, 0], tr: Pt = [W - 1, 0], br: Pt = [W - 1, H - 1], bl: Pt = [0, H - 1];
  let mTL = Infinity, mBR = -Infinity, mTR = -Infinity, mBL = Infinity;
  for (let p = 0; p < W * H; p++) {
    if (label[p] !== bestLabel) continue;
    const x = p % W, y = (p / W) | 0;
    if (x + y < mTL) { mTL = x + y; tl = [x, y]; }
    if (x + y > mBR) { mBR = x + y; br = [x, y]; }
    if (x - y > mTR) { mTR = x - y; tr = [x, y]; }
    if (x - y < mBL) { mBL = x - y; bl = [x, y]; }
  }
  return [tl, tr, br, bl];
}

/** Homography mapping the square [0,S]² onto the quad (tl,tr,br,bl). */
export function squareToQuad(S: number, q: [Pt, Pt, Pt, Pt]) {
  const src: Pt[] = [[0, 0], [S, 0], [S, S], [0, S]];
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = q[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return (x: number, y: number): Pt => {
    const w = h[6] * x + h[7] * y + 1;
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  };
}

function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

export function warpToSquare(img: RGBAImage, corners: [Pt, Pt, Pt, Pt], S: number, inset = 2): RGBAImage {
  const map = squareToQuad(S, corners);
  const out = createImage(S, S);
  const { width: W, height: H, data } = img;
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const sx = inset + ((x + 0.5) * (S - 2 * inset)) / S, sy = inset + ((y + 0.5) * (S - 2 * inset)) / S;
      let [u, v] = map(sx, sy);
      u = Math.max(0, Math.min(W - 1.001, u)); v = Math.max(0, Math.min(H - 1.001, v));
      const x0 = u | 0, y0 = v | 0, fx = u - x0, fy = v - y0;
      const o = (y * S + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const p = (yy: number, xx: number) => data[(yy * W + xx) * 4 + ch];
        out.data[o + ch] = (p(y0, x0) * (1 - fx) + p(y0, x0 + 1) * fx) * (1 - fy) + (p(y0 + 1, x0) * (1 - fx) + p(y0 + 1, x0 + 1) * fx) * fy;
      }
      out.data[o + 3] = 255;
    }
  return out;
}

/** Divides out uneven lighting using the local paper brightness (90th percentile per block). */
export function normalizeIllumination(img: RGBAImage, block = 40): RGBAImage {
  const { width: W, height: H, data } = img;
  const bw = Math.ceil(W / block), bh = Math.ceil(H / block);
  const bg = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      const vals: number[] = [];
      for (let y = by * block; y < Math.min(H, (by + 1) * block); y++)
        for (let x = bx * block; x < Math.min(W, (bx + 1) * block); x++) vals.push(lumaAt(data, (y * W + x) * 4));
      vals.sort((a, b) => a - b);
      bg[by * bw + bx] = Math.max(60, vals[Math.floor(vals.length * 0.9)]);
    }
  const out = createImage(W, H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const gx = Math.max(0, Math.min(bw - 1.001, x / block - 0.5)), gy = Math.max(0, Math.min(bh - 1.001, y / block - 0.5));
      const x0 = gx | 0, y0 = gy | 0, fx = gx - x0, fy = gy - y0;
      const at = (yy: number, xx: number) => bg[Math.min(bh - 1, yy) * bw + Math.min(bw - 1, xx)];
      const b = (at(y0, x0) * (1 - fx) + at(y0, x0 + 1) * fx) * (1 - fy) + (at(y0 + 1, x0) * (1 - fx) + at(y0 + 1, x0 + 1) * fx) * fy;
      const o = (y * W + x) * 4, k = 250 / b;
      out.data[o] = data[o] * k; out.data[o + 1] = data[o + 1] * k; out.data[o + 2] = data[o + 2] * k; out.data[o + 3] = 255;
    }
  return out;
}

export function median3(img: RGBAImage): RGBAImage {
  const { width: W, height: H, data } = img;
  const out = createImage(W, H);
  const win = new Array(9);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        let k = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = Math.max(0, Math.min(W - 1, x + dx)), yy = Math.max(0, Math.min(H - 1, y + dy));
            win[k++] = data[(yy * W + xx) * 4 + ch];
          }
        win.sort((a, b) => a - b);
        out.data[o + ch] = win[4];
      }
      out.data[o + 3] = 255;
    }
  return out;
}

export function processImage(capture: RGBAImage, size = PROCESSED_SIZE): RGBAImage {
  const corners = findPaperCorners(capture);
  return median3(normalizeIllumination(warpToSquare(capture, corners, size)));
}
