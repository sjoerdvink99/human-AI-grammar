// P2 tool extract: selected_annotation_1 + stroke_types_1* + page_images_1* + word_positions_1*
//   -> annotation_images_1* + annotated_text_1
import type { Cluster, ExtractedAnnotation, PageImage, Stroke, StrokeType, Word } from '../types';
import { pointInPolygon, strokeBBox } from './geometry';

const center = (w: Word) => ({ x: w.x + w.w / 2, y: w.y + w.h / 2 });
const xOverlap = (w: Word, x0: number, x1: number) => Math.min(w.x + w.w, x1) - Math.max(w.x, x0) > w.w * 0.3;

/** Words targeted by one stroke, depending on its type. */
export function wordsForStroke(stroke: Stroke, type: StrokeType, words: Word[]): Word[] {
  const pw = words.filter((w) => w.page === stroke.page);
  if (!pw.length) return [];
  const b = strokeBBox(stroke);
  const cy = b.y + b.h / 2;
  switch (type) {
    case 'underline': {
      // the line of text whose bottom is closest above the stroke
      const cand = pw.filter((w) => xOverlap(w, b.x, b.x + b.w) && w.y + w.h <= cy + w.h * 0.45 && cy - (w.y + w.h) < w.h * 1.1);
      if (!cand.length) return [];
      const line = cand.reduce((a, c) => (cy - (c.y + c.h) < cy - (a.y + a.h) ? c : a)).line;
      return cand.filter((w) => w.line === line);
    }
    case 'strikethrough':
      return pw.filter((w) => xOverlap(w, b.x, b.x + b.w) && cy >= w.y && cy <= w.y + w.h);
    case 'circle':
      return pw.filter((w) => pointInPolygon(center(w).x, center(w).y, stroke.points));
    case 'bracket':
      return pw.filter((w) => center(w).y >= b.y && center(w).y <= b.y + b.h);
    case 'margin_note':
    case 'mark': {
      const hit = pw.filter((w) => w.x < b.x + b.w && w.x + w.w > b.x && w.y < b.y + b.h && w.y + w.h > b.y);
      if (hit.length && type === 'mark') return hit;
      // nearest line of text, vertically
      const nearest = pw.reduce((a, c) => (Math.abs(center(c).y - cy) < Math.abs(center(a).y - cy) ? c : a));
      return pw.filter((w) => w.line === nearest.line);
    }
  }
}

export function annotatedWords(strokes: Stroke[], types: StrokeType[], words: Word[]): Word[] {
  const set = new Map<number, Word>();
  strokes.forEach((s, k) => wordsForStroke(s, types[k], words).forEach((w) => set.set(w.i, w)));
  return [...set.values()].sort((a, b) => a.i - b.i);
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

/** Crop of the page around the cluster with the ink drawn on top. */
export async function annotationImage(cluster: Cluster, strokes: Stroke[], page: PageImage): Promise<string> {
  const pad = 40;
  const x = Math.max(0, cluster.bbox.x - pad);
  const y = Math.max(0, cluster.bbox.y - pad);
  const w = Math.min(page.width - x, cluster.bbox.w + pad * 2);
  const h = Math.min(page.height - y, cluster.bbox.h + pad * 2);
  const img = await loadImage(page.src);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
  ctx.strokeStyle = '#d11';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of strokes) {
    ctx.beginPath();
    s.points.forEach((p, k) => (k ? ctx.lineTo(p.x - x, p.y - y) : ctx.moveTo(p.x - x, p.y - y)));
    ctx.stroke();
  }
  return canvas.toDataURL('image/png');
}

export async function extractAnnotation(
  cluster: Cluster,
  strokes: Stroke[],
  strokeTypes: StrokeType[],
  words: Word[],
  page: PageImage,
): Promise<ExtractedAnnotation> {
  const ws = annotatedWords(strokes, strokeTypes, words);
  return {
    clusterId: cluster.id,
    annotationImages: [await annotationImage(cluster, strokes, page)],
    annotatedText: ws.map((w) => w.text).join(' '),
    wordIndices: ws.map((w) => w.i),
    strokeTypes,
  };
}
