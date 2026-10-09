// P2 tool assign: selected_annotation_1 + word_positions_1* -> stroke_types_1*
import type { Stroke, StrokeType, Word } from '../types';
import { pathLength, strokeBBox } from './geometry';

export function assignStrokeType(stroke: Stroke, words: Word[], textLeft: number, textRight: number): StrokeType {
  const b = strokeBBox(stroke);
  const pts = stroke.points;
  const first = pts[0], last = pts[pts.length - 1];
  const diag = Math.hypot(b.w, b.h) || 1;
  const closure = Math.hypot(last.x - first.x, last.y - first.y) / diag;
  const len = pathLength(pts);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const pageWords = words.filter((w) => w.page === stroke.page);
  const lineH = pageWords.length ? median(pageWords.map((w) => w.h)) : 20;
  const inMargin = cx < textLeft - 4 || cx > textRight + 4;

  // closed loop around something
  if (closure < 0.3 && b.w > lineH * 0.8 && b.h > lineH * 0.6 && len > 1.7 * Math.max(b.w, b.h)) return 'circle';

  // mostly horizontal line
  if (b.h < Math.max(lineH * 0.6, b.w * 0.18) && b.w > lineH * 0.8 && !inMargin) {
    const over = pageWords.filter((w) => w.x < b.x + b.w && w.x + w.w > b.x && cy > w.y - 2 && cy < w.y + w.h + lineH * 0.7);
    // through the middle of a word -> strikethrough, beneath words -> underline
    const through = over.some((w) => cy > w.y + w.h * 0.3 && cy < w.y + w.h * 0.68);
    return through ? 'strikethrough' : 'underline';
  }

  // tall thin line, usually in the margin next to a passage
  if (b.w < b.h * 0.35 && b.h > lineH * 1.2) return 'bracket';

  if (inMargin) return 'margin_note';
  return 'mark';
}

export function textExtent(words: Word[], page: number): { left: number; right: number } {
  const ws = words.filter((w) => w.page === page);
  if (!ws.length) return { left: 0, right: Infinity };
  const lefts = ws.map((w) => w.x).sort((a, b) => a - b);
  const rights = ws.map((w) => w.x + w.w).sort((a, b) => a - b);
  // robust extent: 2nd/98th percentile
  return { left: lefts[Math.floor(lefts.length * 0.02)], right: rights[Math.floor(rights.length * 0.98)] };
}

export function assignStrokeTypes(strokes: Stroke[], words: Word[]): StrokeType[] {
  return strokes.map((s) => {
    const { left, right } = textExtent(words, s.page);
    return assignStrokeType(s, words, left, right);
  });
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
