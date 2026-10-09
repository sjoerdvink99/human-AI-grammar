// Deterministic [tool] code: mask rasterisation, translate (r5 -> r6 + r7 + r8), compositing.
// Pure functions over plain arrays so they run in the browser and in Node tests.
// Masks are Uint8Array(width*height) holding 0 or 1. Images are RGBA Uint8ClampedArray.

/** Rasterise polygons [[x,y]...] into a binary mask (even-odd fill, pixel centres). */
export function rasterizePolygons(polygons, width, height) {
  const mask = new Uint8Array(width * height);
  for (const poly of polygons) {
    if (poly.length < 3) continue;
    let minY = Infinity, maxY = -Infinity;
    for (const [, y] of poly) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(height - 1, Math.ceil(maxY));
    for (let y = y0; y <= y1; y++) {
      const cy = y + 0.5;
      const xs = [];
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i], [xj, yj] = poly[j];
        if ((yi > cy) !== (yj > cy)) xs.push(xi + ((cy - yi) / (yj - yi)) * (xj - xi));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const a = Math.max(0, Math.ceil(xs[k] - 0.5)), b = Math.min(width - 1, Math.floor(xs[k + 1] - 0.5));
        for (let x = a; x <= b; x++) mask[y * width + x] ^= 1;
      }
    }
  }
  return mask;
}

function disk(mask, width, height, cx, cy, r, value) {
  for (let y = Math.max(0, cy - r); y <= Math.min(height - 1, cy + r); y++)
    for (let x = Math.max(0, cx - r); x <= Math.min(width - 1, cx + r); x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) mask[y * width + x] = value;
}

/**
 * Validation of model_2's output against r2: every include-point must be in the mask and
 * every exclude-point outside it. Uncovered include-points get a small disk; exclude-points are carved out.
 */
export function enforcePoints(mask, points, width, height, radius = Math.round(Math.min(width, height) * 0.03)) {
  const out = mask.slice();
  let repaired = 0;
  for (const p of points) {
    const inside = out[p.y * width + p.x] === 1;
    if (p.positive && !inside) { disk(out, width, height, p.x, p.y, radius, 1); repaired++; }
    if (!p.positive && inside) { disk(out, width, height, p.x, p.y, Math.max(2, radius >> 1), 0); repaired++; }
  }
  return { mask: out, repaired };
}

/** Square dilation with a separable max filter. */
export function dilate(mask, width, height, r) {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(mask.length), out = new Uint8Array(mask.length);
  for (let y = 0; y < height; y++) {
    let last = -Infinity;
    for (let x = 0; x < width; x++) if (mask[y * width + x]) last = x; else if (x - last <= r) tmp[y * width + x] = 1;
    for (let x = 0; x < width; x++) if (mask[y * width + x]) tmp[y * width + x] = 1;
    let next = Infinity;
    for (let x = width - 1; x >= 0; x--) { if (mask[y * width + x]) next = x; else if (next - x <= r) tmp[y * width + x] = 1; }
  }
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height; y++) { if (tmp[y * width + x]) { last = y; out[y * width + x] = 1; } else if (y - last <= r) out[y * width + x] = 1; }
    let next = Infinity;
    for (let y = height - 1; y >= 0; y--) { if (tmp[y * width + x]) next = y; else if (next - y <= r) out[y * width + x] = 1; }
  }
  return out;
}

/** Bounding box of the mask, padded and clamped. Null for an empty mask. */
export function maskBox(mask, width, height, pad = 0) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      if (mask[y * width + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
  x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * [tool translate]: (r1 + r5 + dilation from r3/r11) -> r6 masked image + r7 inpainting mask + r8 region.
 */
export function toolTranslate(rgba, r5, width, height, dilation) {
  const r7 = dilate(r5, width, height, dilation);
  const pad = Math.round(Math.max(16, Math.min(width, height) * 0.06));
  const r8 = maskBox(r7, width, height, pad);
  if (!r8) throw new Error('the mask is empty');
  const r6 = new Uint8ClampedArray(rgba);
  for (let i = 0; i < r7.length; i++) if (r7[i]) { r6[i * 4] = 128; r6[i * 4 + 1] = 128; r6[i * 4 + 2] = 128; r6[i * 4 + 3] = 255; }
  return { r6, r7, r8 };
}

/** Crop an RGBA image or a mask (as white/black RGBA) to a box. */
export function crop(rgba, width, box) {
  const out = new Uint8ClampedArray(box.w * box.h * 4);
  for (let y = 0; y < box.h; y++) {
    const src = ((box.y + y) * width + box.x) * 4;
    out.set(rgba.subarray(src, src + box.w * 4), y * box.w * 4);
  }
  return out;
}
export function maskToRgba(mask) {
  const out = new Uint8ClampedArray(mask.length * 4);
  for (let i = 0; i < mask.length; i++) { const v = mask[i] ? 255 : 0; out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v; out[i * 4 + 3] = 255; }
  return out;
}

/** "surrounding" base layer: fill masked pixels by repeatedly averaging known neighbours (onion peel). */
export function surroundingFill(rgba, mask, width, height) {
  const out = new Uint8ClampedArray(rgba);
  const known = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) known[i] = mask[i] ? 0 : 1;
  let frontier = [];
  for (let i = 0; i < mask.length; i++) if (!known[i]) frontier.push(i);
  let guard = width + height;
  while (frontier.length && guard-- > 0) {
    const filled = [], rest = [];
    for (const i of frontier) {
      const x = i % width, y = (i / width) | 0;
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if ((dx || dy) && xx >= 0 && yy >= 0 && xx < width && yy < height && known[yy * width + xx]) {
          const j = (yy * width + xx) * 4; r += out[j]; g += out[j + 1]; b += out[j + 2]; n++;
        }
      }
      if (n) filled.push([i, r / n, g / n, b / n]); else rest.push(i);
    }
    if (!filled.length) break;
    for (const [i, r, g, b] of filled) { out[i * 4] = r; out[i * 4 + 1] = g; out[i * 4 + 2] = b; out[i * 4 + 3] = 255; known[i] = 1; }
    frontier = rest;
  }
  return out;
}

/** Soft alpha from a binary mask (box blur of radius r), values 0..1. */
export function feather(mask, width, height, r) {
  const a = Float32Array.from(mask);
  if (r <= 0) return a;
  const tmp = new Float32Array(a.length), out = new Float32Array(a.length), n = 2 * r + 1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let s = 0; for (let k = -r; k <= r; k++) s += a[y * width + Math.min(width - 1, Math.max(0, x + k))];
    tmp[y * width + x] = s / n;
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let s = 0; for (let k = -r; k <= r; k++) s += tmp[Math.min(height - 1, Math.max(0, y + k)) * width + x];
    out[y * width + x] = Math.min(1, (s / n) * 2); // interior stays 1, soft edge just outside the mask
  }
  return out;
}

/**
 * Compose model_3's output into a new version of r1:
 * outside the mask the old pixels; inside, the base layer with the SVG patch (already rasterised to `patch`) on top.
 */
export function composite(rgba, width, height, r7, box, base, patch, featherRadius = 2) {
  let layer = new Uint8ClampedArray(rgba);
  if (base === 'surrounding') {
    // fill only within the box for speed
    const sub = crop(rgba, width, box), subMask = new Uint8Array(box.w * box.h);
    for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) subMask[y * box.w + x] = r7[(box.y + y) * width + box.x + x];
    const filled = surroundingFill(sub, subMask, box.w, box.h);
    for (let y = 0; y < box.h; y++) layer.set(filled.subarray(y * box.w * 4, (y + 1) * box.w * 4), ((box.y + y) * width + box.x) * 4);
  } else if (base === 'none') {
    layer = new Uint8ClampedArray(rgba.length);
  }
  const alpha = feather(r7, width, height, featherRadius);
  const out = new Uint8ClampedArray(rgba);
  for (let y = 0; y < box.h; y++) for (let x = 0; x < box.w; x++) {
    const gi = (box.y + y) * width + box.x + x, pi = (y * box.w + x) * 4, a = alpha[gi];
    if (!a) continue;
    const pa = patch[pi + 3] / 255;
    for (let c = 0; c < 3; c++) {
      const under = base === 'none' ? rgba[gi * 4 + c] * (1 - pa) : layer[gi * 4 + c];
      const inside = patch[pi + c] * pa + under * (1 - pa);
      out[gi * 4 + c] = inside * a + rgba[gi * 4 + c] * (1 - a);
    }
    out[gi * 4 + 3] = 255;
  }
  return out;
}
