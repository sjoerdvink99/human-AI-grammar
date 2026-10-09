import type { Rect, SaliencyGrid, TextLayout } from '../../../shared/types.ts';

/** All rects here are normalized to 0..1 of the image/chart size. */

/** Mean saliency inside a normalized rect (area-weighted over grid cells). */
export function saliencyIn(grid: SaliencyGrid, r: Rect): number {
  const rows = grid.length, cols = grid[0]?.length ?? 0;
  let sum = 0, area = 0;
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    const cx1 = j / cols, cy1 = i / rows, cx2 = (j + 1) / cols, cy2 = (i + 1) / rows;
    const ow = Math.max(0, Math.min(cx2, r.x + r.w) - Math.max(cx1, r.x));
    const oh = Math.max(0, Math.min(cy2, r.y + r.h) - Math.max(cy1, r.y));
    sum += ow * oh * grid[i][j]; area += ow * oh;
  }
  return area ? sum / area : 0;
}

/** tool_6 extract: saliency map -> salient regions (connected components of cells above threshold). */
export function extractRegions(grid: SaliencyGrid, threshold = 0.5): Rect[] {
  const rows = grid.length, cols = grid[0]?.length ?? 0;
  const seen = grid.map((r) => r.map(() => false));
  const out: Rect[] = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
    if (seen[i][j] || grid[i][j] < threshold) continue;
    let r1 = i, r2 = i, c1 = j, c2 = j;
    const stack = [[i, j]];
    seen[i][j] = true;
    while (stack.length) {
      const [a, b] = stack.pop()!;
      r1 = Math.min(r1, a); r2 = Math.max(r2, a); c1 = Math.min(c1, b); c2 = Math.max(c2, b);
      for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const na = a + da, nb = b + db;
        if (na >= 0 && na < rows && nb >= 0 && nb < cols && !seen[na][nb] && grid[na][nb] >= threshold) { seen[na][nb] = true; stack.push([na, nb]); }
      }
    }
    out.push({ x: c1 / cols, y: r1 / rows, w: (c2 - c1 + 1) / cols, h: (r2 - r1 + 1) / rows });
  }
  return out;
}

function overlap(a: Rect, b: Rect) {
  const w = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const h = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (w * h) / (a.w * a.h || 1);
}

/** tool_6 select (process 11): salient regions + saliency -> narrative layout (caption box in the least salient area). */
export function selectNarrativeLayout(grid: SaliencyGrid, regions: Rect[], textLength: number): TextLayout {
  const h = Math.min(0.42, 0.16 + textLength / 1400);
  const w = 0.4;
  const candidates: Rect[] = [
    { x: 0.04, y: 0.06, w, h }, { x: 0.56, y: 0.06, w, h }, { x: 0.04, y: 0.94 - h, w, h }, { x: 0.56, y: 0.94 - h, w, h },
    { x: 0.04, y: 0.5 - h / 2, w, h }, { x: 0.56, y: 0.5 - h / 2, w, h },
    { x: 0.1, y: 0.04, w: 0.8, h: h * 0.6 }, { x: 0.1, y: 0.96 - h * 0.6, w: 0.8, h: h * 0.6 },
  ];
  let best = candidates[0], bestCost = Infinity;
  for (const c of candidates) {
    const cost = saliencyIn(grid, c) + 0.6 * regions.reduce((a, r) => a + overlap(c, r), 0);
    if (cost < bestCost) { bestCost = cost; best = c; }
  }
  return { textBox: best, anchor: null };
}

/** tool_6 select (process 12): chart saliency + target bounds -> annotation layout (callout near the target, away from salient marks). */
export function selectAnnotationLayout(grid: SaliencyGrid, target: Rect | null, textLength: number): TextLayout {
  const w = Math.min(0.42, 0.14 + textLength * 0.006), h = 0.12;
  const t = target ?? { x: 0.45, y: 0.45, w: 0.1, h: 0.1 };
  const anchor = { x: t.x + t.w / 2, y: t.y + Math.min(t.h / 2, 0.05) };
  const gap = 0.04;
  const raw: Rect[] = [
    { x: anchor.x - w / 2, y: t.y - h - gap, w, h }, { x: anchor.x - w / 2, y: t.y + t.h + gap, w, h },
    { x: t.x - w - gap, y: anchor.y - h / 2, w, h }, { x: t.x + t.w + gap, y: anchor.y - h / 2, w, h },
    { x: t.x - w - gap, y: t.y - h - gap, w, h }, { x: t.x + t.w + gap, y: t.y - h - gap, w, h },
    { x: 0.03, y: 0.03, w, h }, { x: 0.97 - w, y: 0.03, w, h },
  ];
  const clamp = (r: Rect): Rect => ({ ...r, x: Math.min(Math.max(0.01, r.x), 0.99 - r.w), y: Math.min(Math.max(0.01, r.y), 0.99 - r.h) });
  let best = clamp(raw[0]), bestCost = Infinity;
  for (const c of raw.map(clamp)) {
    const dx = c.x + c.w / 2 - anchor.x, dy = c.y + c.h / 2 - anchor.y;
    const cost = saliencyIn(grid, c) + 1.5 * overlap(c, t) + 0.6 * Math.hypot(dx, dy);
    if (cost < bestCost) { bestCost = cost; best = c; }
  }
  return { textBox: best, anchor };
}
