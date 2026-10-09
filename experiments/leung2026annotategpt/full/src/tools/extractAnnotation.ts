// Process 2, [tool extract]: selected_annotation + page_images + word_positions
//   -> annotation_images* (close-up and context) + annotated_text
import type { AnnotatedText, AnnotationCluster, AnnotationImages, BBox, PageImage, PenStroke, WordPosition } from '../types';
import { contains, expand, intersects, linesOf } from './geometry';

const imageCache = new Map<string, Promise<HTMLImageElement>>();
function loadImage(src: string): Promise<HTMLImageElement> {
  let p = imageCache.get(src);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
    imageCache.set(src, p);
  }
  return p;
}

function clampBox(b: BBox): BBox {
  const x = Math.max(0, b.x), y = Math.max(0, b.y);
  return { x, y, w: Math.min(1, b.x + b.w) - x, h: Math.min(1, b.y + b.h) - y };
}

async function crop(page: PageImage, region: BBox, strokes: PenStroke[], maxW: number): Promise<string> {
  const img = await loadImage(page.dataUrl);
  const r = clampBox(region);
  const sx = r.x * page.width, sy = r.y * page.height, sw = r.w * page.width, sh = r.h * page.height;
  const scale = Math.min(1, maxW / sw);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * scale));
  c.height = Math.max(1, Math.round(sh * scale));
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  ctx.strokeStyle = '#d12a2a';
  ctx.lineWidth = Math.max(2, 3 * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.beginPath();
    s.points.forEach((p, i) => {
      const x = (p.x * page.width - sx) * scale, y = (p.y * page.height - sy) * scale;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  return c.toDataURL('image/png');
}

export async function extractAnnotationImages(
  cluster: AnnotationCluster,
  strokes: PenStroke[],
  page: PageImage,
): Promise<AnnotationImages> {
  const closeRegion = expand(cluster.bbox, 0.04, 0.025);
  const contextRegion: BBox = { x: 0, y: cluster.bbox.y - 0.12, w: 1, h: cluster.bbox.h + 0.24 };
  const [closeUp, context] = await Promise.all([
    crop(page, closeRegion, strokes, 900),
    crop(page, contextRegion, strokes, 1000),
  ]);
  return { closeUp, context };
}

/** Words under (or right above an underline of) the ink; for margin marks, the lines beside it. */
export function extractAnnotatedText(
  cluster: AnnotationCluster,
  words: WordPosition[],
  documentText: string,
): AnnotatedText {
  const pageWords = words.filter((w) => w.page === cluster.page);
  const zone = { ...expand(cluster.bbox, 0.004, 0.004) };
  // A flat mark (underline) sits just below its words: reach up one text line.
  if (cluster.bbox.h < 0.012) { zone.y -= 0.016; zone.h += 0.016; }
  // A word counts as marked when its centre lies inside the zone.
  let marked = pageWords.filter((w) => contains(zone, w.x + w.w / 2, w.y + w.h / 2));

  if (!marked.length) {
    // Margin mark: take the lines vertically overlapping the ink.
    const band = { x: 0, y: cluster.bbox.y - 0.005, w: 1, h: cluster.bbox.h + 0.01 };
    marked = linesOf(pageWords).filter((line) => intersects(band, line[0])).flat();
  }
  if (!marked.length) {
    // Nothing nearby: nearest line.
    const cy = cluster.bbox.y + cluster.bbox.h / 2;
    const nearest = pageWords.reduce<WordPosition | null>(
      (best, w) => (!best || Math.abs(w.y - cy) < Math.abs(best.y - cy) ? w : best), null);
    if (nearest) marked = linesOf(pageWords).find((l) => l.includes(nearest)) ?? [];
  }

  marked.sort((a, b) => a.index - b.index);
  const start = marked[0]?.charStart ?? 0;
  const end = marked[marked.length - 1]?.charEnd ?? 0;
  return {
    marked: marked.map((w) => w.text).join(' '),
    context: sentenceAround(documentText, start, end),
    wordIndices: marked.map((w) => w.index),
  };
}

/** Sentence(s) containing the character range. */
export function sentenceAround(text: string, start: number, end: number): string {
  const boundary = /[.!?]["')\]]?\s|\n\n/g;
  let s = 0;
  let e = text.length;
  let m: RegExpExecArray | null;
  while ((m = boundary.exec(text))) {
    const after = m.index + m[0].length;
    if (after <= start) s = after;
    else if (m.index + 1 >= end) { e = m.index + 1; break; }
  }
  return text.slice(s, e).replace(/\s+/g, ' ').trim();
}
