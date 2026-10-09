// model_1 extract: click → found_object + object_mask.
// Stand-in for a promptable segmentation model (no such model is available locally):
// click-seeded, edge-aware colour region growing, morphological closing, hole filling and
// largest-component selection. Replace segmentObject() to plug in a real segmenter.

export interface Mask {
  width: number;
  height: number;
  data: Uint8Array; // 1 = object
}

export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function emptyMask(width: number, height: number): Mask {
  return { width, height, data: new Uint8Array(width * height) };
}

/** Region-grow from a seed point. tolerance ~ 10..80 (RGB distance). */
export function growRegion(img: ImageData, seedX: number, seedY: number, tolerance: number): Mask {
  const { width: W, height: H, data: px } = img;
  const mask = emptyMask(W, H);
  const sx = Math.max(0, Math.min(W - 1, Math.round(seedX)));
  const sy = Math.max(0, Math.min(H - 1, Math.round(seedY)));
  // Seed colour: mean of 5x5 neighbourhood.
  let r = 0, g = 0, b = 0, n = 0;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const x = sx + dx, y = sy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = (y * W + x) * 4;
      r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
    }
  r /= n; g /= n; b /= n;
  const tol2 = tolerance * tolerance;
  const edge2 = (tolerance * 0.6) ** 2;
  const queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  queue[tail++] = sy * W + sx;
  mask.data[sy * W + sx] = 1;
  let sr = r, sg = g, sb = b, cnt = 1;
  while (head < tail) {
    const p = queue[head++];
    const x = p % W, y = (p / W) | 0;
    const pi = p * 4;
    const nb = [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1];
    for (const q of nb) {
      if (q < 0 || mask.data[q]) continue;
      const qi = q * 4;
      const mr = sr / cnt, mg = sg / cnt, mb = sb / cnt;
      const dm = (px[qi] - mr) ** 2 + (px[qi + 1] - mg) ** 2 + (px[qi + 2] - mb) ** 2;
      const dn = (px[qi] - px[pi]) ** 2 + (px[qi + 1] - px[pi + 1]) ** 2 + (px[qi + 2] - px[pi + 2]) ** 2;
      if (dm <= tol2 && dn <= edge2) {
        mask.data[q] = 1;
        queue[tail++] = q;
        sr += px[qi]; sg += px[qi + 1]; sb += px[qi + 2]; cnt++;
      }
    }
  }
  return mask;
}

function morph(m: Mask, radius: number, dilate: boolean): Mask {
  const { width: W, height: H } = m;
  // Separable box structuring element.
  const tmp = new Uint8Array(W * H);
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = dilate ? 0 : 1;
      for (let k = -radius; k <= radius; k++) {
        const xx = x + k;
        const s = xx < 0 || xx >= W ? 0 : m.data[y * W + xx];
        if (dilate ? s : !s) { v = dilate ? 1 : 0; break; }
      }
      tmp[y * W + x] = v;
    }
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = dilate ? 0 : 1;
      for (let k = -radius; k <= radius; k++) {
        const yy = y + k;
        const s = yy < 0 || yy >= H ? 0 : tmp[yy * W + x];
        if (dilate ? s : !s) { v = dilate ? 1 : 0; break; }
      }
      out[y * W + x] = v;
    }
  return { width: W, height: H, data: out };
}

export function closeMask(m: Mask, radius = 2): Mask {
  return morph(morph(m, radius, true), radius, false);
}

/** Fill holes: background pixels not reachable from the border become object. */
export function fillHoles(m: Mask): Mask {
  const { width: W, height: H } = m;
  const outside = new Uint8Array(W * H);
  const queue = new Int32Array(W * H);
  let head = 0, tail = 0;
  const push = (p: number) => {
    if (!m.data[p] && !outside[p]) { outside[p] = 1; queue[tail++] = p; }
  };
  for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
  while (head < tail) {
    const p = queue[head++];
    const x = p % W, y = (p / W) | 0;
    if (x > 0) push(p - 1);
    if (x < W - 1) push(p + 1);
    if (y > 0) push(p - W);
    if (y < H - 1) push(p + W);
  }
  const data = new Uint8Array(W * H);
  for (let i = 0; i < data.length; i++) data[i] = outside[i] ? 0 : 1;
  return { width: W, height: H, data };
}

/** Keep the largest 4-connected component. */
export function largestComponent(m: Mask): Mask {
  const { width: W, height: H } = m;
  const lab = new Int32Array(W * H);
  const queue = new Int32Array(W * H);
  let best = 0, bestSize = 0, next = 1;
  for (let s = 0; s < W * H; s++) {
    if (!m.data[s] || lab[s]) continue;
    let head = 0, tail = 0, size = 0;
    queue[tail++] = s;
    lab[s] = next;
    while (head < tail) {
      const p = queue[head++];
      size++;
      const x = p % W, y = (p / W) | 0;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
        if (q >= 0 && m.data[q] && !lab[q]) { lab[q] = next; queue[tail++] = q; }
      }
    }
    if (size > bestSize) { bestSize = size; best = next; }
    next++;
  }
  const data = new Uint8Array(W * H);
  for (let i = 0; i < data.length; i++) data[i] = lab[i] === best && best ? 1 : 0;
  return { width: W, height: H, data };
}

export function maskBBox(m: Mask): BBox | null {
  let x0 = m.width, y0 = m.height, x1 = -1, y1 = -1;
  for (let y = 0; y < m.height; y++)
    for (let x = 0; x < m.width; x++)
      if (m.data[y * m.width + x]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

export function cropMask(m: Mask, b: BBox): Mask {
  const out = emptyMask(b.w, b.h);
  for (let y = 0; y < b.h; y++)
    for (let x = 0; x < b.w; x++) out.data[y * b.w + x] = m.data[(y + b.y) * m.width + (x + b.x)];
  return out;
}

export function unionMasks(a: Mask, b: Mask, subtract = false): Mask {
  const data = new Uint8Array(a.data.length);
  for (let i = 0; i < data.length; i++) data[i] = subtract ? (a.data[i] && !b.data[i] ? 1 : 0) : a.data[i] | b.data[i];
  return { width: a.width, height: a.height, data };
}

/** Clean up a raw grown region into an object mask. */
export function refineMask(m: Mask): Mask {
  return largestComponent(fillHoles(closeMask(m, 2)));
}

/**
 * model_1 extract: segment the object under a click.
 * Returns the full-size object mask; combine with `previous` to add (shift) or subtract (alt) regions.
 */
export function segmentObject(
  img: ImageData,
  click: { x: number; y: number },
  tolerance: number,
  previous?: Mask | null,
  mode: 'replace' | 'add' | 'subtract' = 'replace',
): Mask {
  const grown = growRegion(img, click.x, click.y, tolerance);
  if (!previous || mode === 'replace') return refineMask(grown);
  return refineMask(unionMasks(previous, grown, mode === 'subtract'));
}
