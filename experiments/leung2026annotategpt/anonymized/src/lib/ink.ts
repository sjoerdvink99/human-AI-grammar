// Deterministic tool steps on ink.
//   process 1: [tool compose]  r5* -> r6*
//   process 2: [tool assign]   r8 -> r9*;  [tool extract] -> r10* + r11;  [tool match] -> r12*
import type { InkGroup, MarkLabel, PageImage, Pt, Rect, Stroke, WordRecord } from '../types';

export const GROUP_IDLE_MS = 1500; // strokes closer in time than this may join one group
const GROUP_GAP = 40; // and must be within this many page units of the group

export function bboxOf(points: Pt[]): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
export function unionRect(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}
export function intersects(a: Rect, b: Rect, pad = 0): boolean {
  return a.x - pad < b.x + b.w && b.x - pad < a.x + a.w && a.y - pad < b.y + b.h && b.y - pad < a.y + a.h;
}
const xOverlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));

/** [tool compose] r5* -> r6*: group strokes by page, time and proximity. Group id derives from its first stroke. */
export function composeGroups(strokes: Stroke[], purposeOf: Record<string, string> = {}): InkGroup[] {
  const sorted = [...strokes].sort((a, b) => a.t0 - b.t0);
  const groups: (InkGroup & { lastT: number })[] = [];
  for (const s of sorted) {
    const b = bboxOf(s.points);
    const g = groups[groups.length - 1];
    if (g && g.page === s.page && s.t0 - g.lastT < GROUP_IDLE_MS && intersects(g.bbox, b, GROUP_GAP)) {
      g.strokeIds.push(s.id);
      g.bbox = unionRect(g.bbox, b);
      g.lastT = s.t1;
    } else {
      const id = `g_${s.id}`;
      groups.push({ id, page: s.page, strokeIds: [s.id], bbox: b, lastT: s.t1, purposeId: purposeOf[id] });
    }
  }
  return groups.map(({ lastT: _lastT, ...g }) => g);
}

function pathLength(pts: Pt[]) {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return l;
}
const meanY = (pts: Pt[]) => pts.reduce((s, p) => s + p.y, 0) / pts.length;

/** [tool assign] r8 -> r9*: classify each stroke from its geometry relative to the text */
export function assignLabel(stroke: Stroke, words: WordRecord[]): MarkLabel {
  if (stroke.tool === 'highlighter') return 'highlight';
  const pageWords = words.filter((w) => w.page === stroke.page);
  const b = bboxOf(stroke.points);
  const len = pathLength(stroke.points);
  if (pageWords.length) {
    const colMin = Math.min(...pageWords.map((w) => w.x));
    const colMax = Math.max(...pageWords.map((w) => w.x + w.w));
    if (b.x + b.w < colMin - 4 || b.x > colMax + 4) return 'margin';
  }
  const first = stroke.points[0], last = stroke.points[stroke.points.length - 1];
  const closure = Math.hypot(first.x - last.x, first.y - last.y) / Math.max(len, 1);
  if (closure < 0.25 && len > 60 && b.h > 12 && b.w > 12) return 'circle';
  if (b.h < 14 || b.w / Math.max(b.h, 1) > 4) {
    const my = meanY(stroke.points);
    const near = pageWords.filter((w) => xOverlap(w, b) > 0);
    if (near.some((w) => my > w.y + w.h * 0.25 && my < w.y + w.h * 0.72)) return 'strikethrough';
    if (near.some((w) => my >= w.y + w.h * 0.72 && my < w.y + w.h + 14)) return 'underline';
    return near.length ? 'underline' : 'freeform';
  }
  return 'freeform';
}

function pointInPoly(p: Pt, poly: Pt[]) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** words a single stroke marks, according to its label */
export function wordsUnderStroke(stroke: Stroke, label: MarkLabel, words: WordRecord[]): number[] {
  const pw = words.filter((w) => w.page === stroke.page);
  const b = bboxOf(stroke.points);
  switch (label) {
    case 'underline': {
      const my = meanY(stroke.points);
      const cands = pw.filter((w) => xOverlap(w, b) > w.w * 0.4 && my > w.y + w.h * 0.5 && my < w.y + w.h + 16);
      if (!cands.length) return [];
      const best = cands.reduce((a, c) => (Math.abs(c.y + c.h - my) < Math.abs(a.y + a.h - my) ? c : a));
      return cands.filter((w) => w.line === best.line).map((w) => w.i);
    }
    case 'strikethrough':
    case 'highlight':
      return pw.filter((w) => intersects(w, b, 2) && xOverlap(w, b) > w.w * 0.4).map((w) => w.i);
    case 'circle':
      return pw.filter((w) => pointInPoly({ x: w.x + w.w / 2, y: w.y + w.h / 2 }, stroke.points)).map((w) => w.i);
    case 'margin': {
      const lines = new Set(pw.filter((w) => w.y + w.h / 2 >= b.y && w.y + w.h / 2 <= b.y + b.h).map((w) => w.line));
      return pw.filter((w) => lines.has(w.line)).map((w) => w.i);
    }
    default:
      return pw.filter((w) => intersects(w, b, 2)).map((w) => w.i);
  }
}

/** [tool extract] -> r11 marked text + word indices */
export function extractMarkedText(strokes: Stroke[], labels: MarkLabel[], words: WordRecord[]) {
  const idx = new Set<number>();
  strokes.forEach((s, k) => wordsUnderStroke(s, labels[k], words).forEach((i) => idx.add(i)));
  const wordIdx = [...idx].sort((a, b) => a - b);
  return { wordIdx, text: wordIdx.map((i) => words[i].text).join(' ') };
}

/** [tool extract] -> r10*: crop of page image with the ink drawn on top */
export function extractCrop(group: InkGroup, strokes: Stroke[], page: PageImage, scale: number, wordBoxes: Rect[]): string {
  let r = group.bbox;
  for (const wb of wordBoxes) r = unionRect(r, wb);
  const pad = 24;
  const x = Math.max(0, r.x - pad), y = Math.max(0, r.y - pad);
  const w = Math.min(page.width - x, r.w + pad * 2), h = Math.min(page.height - y, r.h + pad * 2);
  const out = document.createElement('canvas');
  const k = Math.min(1.5, 700 / Math.max(w, 1));
  out.width = Math.max(1, Math.round(w * k));
  out.height = Math.max(1, Math.round(h * k));
  const ctx = out.getContext('2d')!;
  ctx.drawImage(page.canvas, x * scale, y * scale, w * scale, h * scale, 0, 0, out.width, out.height);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.strokeStyle = s.tool === 'highlighter' ? 'rgba(255,214,0,0.45)' : '#c0262d';
    ctx.lineWidth = (s.tool === 'highlighter' ? 14 : 2.2) * k;
    ctx.beginPath();
    s.points.forEach((p, i) => (i ? ctx.lineTo((p.x - x) * k, (p.y - y) * k) : ctx.moveTo((p.x - x) * k, (p.y - y) * k)));
    ctx.stroke();
  }
  return out.toDataURL('image/png');
}

const ENDS_SENTENCE = /[.!?]["')\]]?$/;

/** [tool match] -> r12*: the sentences that contain the marked words */
export function matchContext(wordIdx: number[], words: WordRecord[], maxWords = 70): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const i of wordIdx) {
    let s = i;
    while (s > 0 && !ENDS_SENTENCE.test(words[s - 1].text) && i - s < maxWords) s--;
    let e = i;
    while (e < words.length - 1 && !ENDS_SENTENCE.test(words[e].text) && e - i < maxWords) e++;
    const key = `${s}-${e}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(words.slice(s, e + 1).map((w) => w.text).join(' '));
  }
  return out.slice(0, 4);
}

/** one rect per line for a set of words */
export function lineRects(wordIdx: number[], words: WordRecord[]): Rect[] {
  const byLine = new Map<number, Rect>();
  for (const i of wordIdx) {
    const w = words[i];
    const r = { x: w.x, y: w.y, w: w.w, h: w.h };
    byLine.set(w.line, byLine.has(w.line) ? unionRect(byLine.get(w.line)!, r) : r);
  }
  return [...byLine.values()];
}
