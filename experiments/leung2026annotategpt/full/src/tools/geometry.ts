import type { BBox, PenStroke, WordPosition } from '../types';

export function strokeBBox(s: PenStroke): BBox {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of s.points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function union(a: BBox, b: BBox): BBox {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

export function expand(b: BBox, dx: number, dy = dx): BBox {
  return { x: b.x - dx, y: b.y - dy, w: b.w + 2 * dx, h: b.h + 2 * dy };
}

export function intersects(a: BBox, b: BBox): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Gap between two boxes (0 if they overlap). */
export function boxDistance(a: BBox, b: BBox): number {
  const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
  const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
  return Math.hypot(dx, dy);
}

export function contains(b: BBox, x: number, y: number): boolean {
  return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

export function pathLength(s: PenStroke, aspect = 1): number {
  let L = 0;
  for (let i = 1; i < s.points.length; i++) {
    const a = s.points[i - 1], b = s.points[i];
    L += Math.hypot(b.x - a.x, (b.y - a.y) * aspect);
  }
  return L;
}

/** Text column of a page: horizontal extent of its words. */
export function textColumn(words: WordPosition[], page: number): { x0: number; x1: number } {
  let x0 = Infinity, x1 = -Infinity;
  for (const w of words) if (w.page === page) { x0 = Math.min(x0, w.x); x1 = Math.max(x1, w.x + w.w); }
  return Number.isFinite(x0) ? { x0, x1 } : { x0: 0.1, x1: 0.9 };
}

/** Group words of one page into visual lines. */
export function linesOf(words: WordPosition[]): WordPosition[][] {
  const lines: WordPosition[][] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last && last[0].page === w.page && Math.abs(last[0].y - w.y) < w.h * 0.5) last.push(w);
    else lines.push([w]);
  }
  return lines;
}
