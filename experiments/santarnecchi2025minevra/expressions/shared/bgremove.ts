// tool_2 modify — deterministic background removal: flood-fill from the image border over pixels close
// to the dominant border colour, make them transparent, feather the edge, and crop to the object.

export interface Pixels {
  width: number;
  height: number;
  data: Uint8ClampedArray; // RGBA
}

export interface BgRemoveResult extends Pixels {
  removedFraction: number;
}

function borderColor(img: Pixels): [number, number, number] {
  const { width: w, height: h, data } = img;
  const counts = new Map<number, number>();
  const visit = (x: number, y: number) => {
    const i = (y * w + x) * 4;
    const key = ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  for (let x = 0; x < w; x++) { visit(x, 0); visit(x, h - 1); }
  for (let y = 0; y < h; y++) { visit(0, y); visit(w - 1, y); }
  let best = 0, bestN = -1;
  for (const [k, n] of counts) if (n > bestN) { best = k; bestN = n; }
  return [((best >> 10) & 31) * 8 + 4, ((best >> 5) & 31) * 8 + 4, (best & 31) * 8 + 4];
}

export function removeBackground(img: Pixels, tolerance = 40): BgRemoveResult {
  const { width: w, height: h } = img;
  const data = new Uint8ClampedArray(img.data);
  const [br, bg, bb] = borderColor(img);
  const close = (p: number) => {
    const i = p * 4;
    if (data[i + 3] < 16) return true;
    return Math.abs(data[i] - br) + Math.abs(data[i + 1] - bg) + Math.abs(data[i + 2] - bb) <= tolerance;
  };
  const bgMask = new Uint8Array(w * h);
  const stack: number[] = [];
  const seed = (x: number, y: number) => {
    const p = y * w + x;
    if (!bgMask[p] && close(p)) { bgMask[p] = 1; stack.push(p); }
  };
  for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
  for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y); }
  while (stack.length) {
    const p = stack.pop()!;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) seed(x - 1, y);
    if (x < w - 1) seed(x + 1, y);
    if (y > 0) seed(x, y - 1);
    if (y < h - 1) seed(x, y + 1);
  }
  let removed = 0;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (bgMask[p]) { data[p * 4 + 3] = 0; removed++; continue; }
      // feather: foreground pixels touching the background get partial alpha
      const edge = (x > 0 && bgMask[p - 1]) || (x < w - 1 && bgMask[p + 1]) || (y > 0 && bgMask[p - w]) || (y < h - 1 && bgMask[p + w]);
      if (edge) data[p * 4 + 3] = Math.min(data[p * 4 + 3], 200);
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return { width: w, height: h, data, removedFraction: 1 };
  const pad = 4;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad); maxY = Math.min(h - 1, maxY + pad);
  const cw = maxX - minX + 1, ch = maxY - minY + 1;
  const out = new Uint8ClampedArray(cw * ch * 4);
  for (let y = 0; y < ch; y++) out.set(data.subarray(((y + minY) * w + minX) * 4, ((y + minY) * w + maxX + 1) * 4), y * cw * 4);
  return { width: cw, height: ch, data: out, removedFraction: removed / (w * h) };
}
