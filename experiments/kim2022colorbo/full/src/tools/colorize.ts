// tool_2 modify: processed_image_1 + segments_1* + ai_palettes_1* -> completed_mandalas_1*
import { cloneImage, type RGBAImage } from '../image';
import { hexToRgb, rgbToHex, type RGB } from '../../shared/color';
import { isColoredPixel, type Extraction } from './extract';
import type { Segment } from './compose';
import type { AiPalette } from './palettes';

/** completed_mandalas item: a fully coloured version of the drawing. */
export interface CompletedMandala {
  palette: AiPalette;
  image: RGBAImage;
  /** 1 where the version adds colour to blank paper (what the projector needs to show) */
  added: Uint8Array;
  assignments: { segmentId: number; hex: string; fromUser: boolean }[];
}

export function colorize(processed: RGBAImage, ex: Extraction, segments: Segment[], palette: AiPalette): CompletedMandala {
  const img = cloneImage(processed);
  const { width: W, height: H } = img;
  const added = new Uint8Array(W * H);
  const pieceColor = new Map<number, RGB>();
  const assignments: CompletedMandala['assignments'] = [];
  const ordered = [...segments].sort((a, b) => a.r - b.r);
  let ci = 0;
  let prev = '';
  for (const seg of ordered) {
    let rgb: RGB;
    if (seg.userColor) rgb = seg.userColor;
    else {
      let hex = palette.colors[ci % palette.colors.length];
      if (hex === prev && palette.colors.length > 1) hex = palette.colors[++ci % palette.colors.length];
      ci++;
      rgb = hexToRgb(hex);
    }
    prev = rgbToHex(rgb);
    assignments.push({ segmentId: seg.id, hex: prev, fromUser: !!seg.userColor });
    for (const pid of seg.pieceIds) pieceColor.set(pid + 1, rgb);
  }
  const d = img.data, src = processed.data;
  for (let p = 0; p < W * H; p++) {
    const lab = ex.labels[p];
    if (!lab) continue;
    const o = p * 4;
    if (isColoredPixel(src[o], src[o + 1], src[o + 2])) continue; // keep the user's own pencil work
    const c = pieceColor.get(lab);
    if (!c) continue;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2];
    added[p] = 1;
  }
  // close the white seams left by the dilated line mask
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const p = y * W + x;
      if (!ex.lineMask[p] || ex.labels[p]) continue;
      const o = p * 4;
      if (0.299 * src[o] + 0.587 * src[o + 1] + 0.114 * src[o + 2] < 140 || isColoredPixel(src[o], src[o + 1], src[o + 2])) continue;
      for (const q of [p - 1, p + 1, p - W, p + W]) {
        if (added[q]) { d[o] = d[q * 4]; d[o + 1] = d[q * 4 + 1]; d[o + 2] = d[q * 4 + 2]; added[p] = 1; break; }
      }
    }
  return { palette, image: img, added, assignments };
}
