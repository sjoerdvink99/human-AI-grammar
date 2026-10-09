// Process 2, [tool assign]: selected_annotation -> stroke_types* (one label per stroke, heuristic)
import type { PenStroke, StrokeType, WordPosition } from '../types';
import { pathLength, strokeBBox, textColumn } from './geometry';

/**
 * @param aspect page height / page width, so lengths are measured in page widths in both axes.
 */
export function classifyStroke(stroke: PenStroke, words: WordPosition[], aspect: number): StrokeType {
  const b = strokeBBox(stroke);
  const w = b.w, h = b.h * aspect;
  const L = pathLength(stroke, aspect);
  const first = stroke.points[0], last = stroke.points[stroke.points.length - 1];
  const chord = Math.hypot(last.x - first.x, (last.y - first.y) * aspect);
  const straightness = L > 0 ? chord / L : 1;
  const closure = L > 0 ? chord / L : 1;

  if (L < 0.012) return 'dot';

  const col = textColumn(words, stroke.page);
  const inMargin = b.x + b.w < col.x0 - 0.005 || b.x > col.x1 + 0.005;

  // Closed loop around something.
  if (closure < 0.2 && w > 0.012 && h > 0.008 && L > 0.04) return 'circle';

  // Mostly horizontal line: underline vs strikethrough depending on where it crosses the words.
  if (h < w * 0.3 && w > 0.025 && straightness > 0.75) {
    if (inMargin) return 'margin_mark';
    const midY = b.y + b.h / 2;
    const over = words.filter(
      (wd) => wd.page === stroke.page && wd.x < b.x + b.w && wd.x + wd.w > b.x &&
        midY > wd.y - wd.h * 0.3 && midY < wd.y + wd.h * 1.3,
    );
    if (!over.length) return 'underline';
    const rel = over.map((wd) => (midY - wd.y) / wd.h).sort((a, c) => a - c)[Math.floor(over.length / 2)];
    return rel > 0.3 && rel < 0.75 ? 'strikethrough' : 'underline';
  }

  // Tall narrow line: bracket / sidebar marking several lines.
  if (w < h * 0.35 && h > 0.03) return 'bracket';

  // Long straight diagonal: arrow.
  if (straightness > 0.85 && L > 0.04) return 'arrow';

  // Back-and-forth ink over a small area.
  if (L / Math.max(w + h, 1e-6) > 3) return inMargin ? 'margin_mark' : 'scribble';

  return inMargin ? 'margin_mark' : 'scribble';
}

export function classifyStrokes(strokes: PenStroke[], words: WordPosition[], aspect: number): StrokeType[] {
  return strokes.map((s) => classifyStroke(s, words, aspect));
}
