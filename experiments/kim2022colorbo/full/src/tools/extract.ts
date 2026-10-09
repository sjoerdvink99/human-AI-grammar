// tool_2 extract: processed_image_1 -> pieces_1* + used_colors_1*
import type { RGBAImage } from '../image';
import { deltaE, rgbToHex, type RGB } from '../../shared/color';

/** pieces: one enclosed region of the drawing (spatial). */
export interface Piece {
  id: number;
  area: number;
  cx: number; cy: number;
  /** the colour applied by the user, or null if the piece is still blank */
  color: RGB | null;
  coloredFraction: number;
}
/** used_colors: a colour the user has already applied (numeric RGB). */
export interface UsedColor { rgb: RGB; hex: string; area: number; pieceIds: number[]; }

export interface Extraction {
  labels: Int32Array; // per pixel piece id + 1, 0 = line/background
  lineMask: Uint8Array;
  pieces: Piece[];
  usedColors: UsedColor[];
  center: [number, number];
  width: number; height: number;
}

export function isLinePixel(r: number, g: number, b: number) {
  const l = 0.299 * r + 0.587 * g + 0.114 * b;
  // paper is normalised to ~250, so printed lines (even blurred by resampling) are well below 140
  return l < 140 && Math.max(r, g, b) - Math.min(r, g, b) < 45;
}
export function isColoredPixel(r: number, g: number, b: number) {
  return 255 - Math.min(r, g, b) > 38 || Math.max(r, g, b) - Math.min(r, g, b) > 24;
}

export function extractPieces(img: RGBAImage, minArea = 25): Extraction {
  const { width: W, height: H, data } = img;
  const N = W * H;
  const raw = new Uint8Array(N);
  for (let p = 0; p < N; p++) raw[p] = isLinePixel(data[p * 4], data[p * 4 + 1], data[p * 4 + 2]) ? 1 : 0;
  // dilate by 1 to swallow anti-aliased halos around the printed lines
  const line = new Uint8Array(N);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let v = 0;
      for (let dy = -1; dy <= 1 && !v; dy++)
        for (let dx = -1; dx <= 1 && !v; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < W && yy < H && raw[yy * W + xx]) v = 1;
        }
      line[y * W + x] = v;
    }

  const labels = new Int32Array(N);
  const pieces: Piece[] = [];
  const tmp = new Int32Array(N);
  let comp = 0;
  for (let p0 = 0; p0 < N; p0++) {
    if (line[p0] || tmp[p0]) continue;
    comp++;
    const pix: number[] = [];
    let touchesBorder = false;
    const stack = [p0];
    tmp[p0] = comp;
    while (stack.length) {
      const p = stack.pop()!;
      pix.push(p);
      const x = p % W, y = (p / W) | 0;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) touchesBorder = true;
      for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1])
        if (q >= 0 && !line[q] && !tmp[q]) { tmp[q] = comp; stack.push(q); }
    }
    if (touchesBorder || pix.length < minArea) continue;
    const id = pieces.length;
    let sx = 0, sy = 0;
    const cr: number[] = [], cg: number[] = [], cb: number[] = [];
    for (const p of pix) {
      labels[p] = id + 1;
      sx += p % W; sy += (p / W) | 0;
      const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2];
      if (isColoredPixel(r, g, b)) { cr.push(r); cg.push(g); cb.push(b); }
    }
    const frac = cr.length / pix.length;
    const med = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
    pieces.push({
      id, area: pix.length, cx: sx / pix.length, cy: sy / pix.length,
      color: frac > 0.4 ? [med(cr), med(cg), med(cb)] : null,
      coloredFraction: frac,
    });
  }

  const totalArea = pieces.reduce((s, p) => s + p.area, 0) || 1;
  const center: [number, number] = [
    pieces.reduce((s, p) => s + p.cx * p.area, 0) / totalArea || W / 2,
    pieces.reduce((s, p) => s + p.cy * p.area, 0) / totalArea || H / 2,
  ];
  return { labels, lineMask: line, pieces, usedColors: clusterUsedColors(pieces), center, width: W, height: H };
}

export function clusterUsedColors(pieces: Piece[], tol = 12): UsedColor[] {
  const out: UsedColor[] = [];
  for (const p of pieces) {
    if (!p.color) continue;
    const c = out.find((u) => deltaE(u.rgb, p.color!) < tol);
    if (c) {
      const a = c.area + p.area;
      c.rgb = c.rgb.map((v, i) => (v * c.area + p.color![i] * p.area) / a) as RGB;
      c.area = a;
      c.pieceIds.push(p.id);
      c.hex = rgbToHex(c.rgb);
    } else out.push({ rgb: [...p.color] as RGB, hex: rgbToHex(p.color), area: p.area, pieceIds: [p.id] });
  }
  return out.sort((a, b) => b.area - a.area);
}
