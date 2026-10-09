// Process 3, [tool translate]: located_annotations* -> highlights*
// Process 4, [tool modify]:    rating + located_annotations* -> reviewed_annotations* + highlights_2*
// Process 5, [tool compose]:   feedback_for_reply + reply -> feedback_thread
import type { Highlight, LocatedAnnotation, PageRect, Rating, WordPosition } from '../types';
import { linesOf } from './geometry';

export function toHighlight(a: LocatedAnnotation, words: WordPosition[]): Highlight {
  const ws = a.highlightWordIndices.map((i) => words[i]).filter(Boolean);
  const rects: PageRect[] = linesOf(ws).map((line) => {
    const x0 = Math.min(...line.map((w) => w.x));
    const x1 = Math.max(...line.map((w) => w.x + w.w));
    const y0 = Math.min(...line.map((w) => w.y));
    const y1 = Math.max(...line.map((w) => w.y + w.h));
    return { page: line[0].page, x: x0 - 0.002, y: y0, w: x1 - x0 + 0.004, h: y1 - y0 };
  });
  return {
    annotationId: a.id,
    rects,
    color: a.rating === 'accept' ? 'accept' : a.rating === 'helpful' ? 'helpful' : 'pending',
  };
}

export function toHighlights(annotations: LocatedAnnotation[], words: WordPosition[]): Highlight[] {
  return annotations.map((a) => toHighlight(a, words));
}

/** Accept / helpful recolour the highlight; reject removes the annotation. */
export function applyRating(annotations: LocatedAnnotation[], id: string, rating: Rating): LocatedAnnotation[] {
  if (rating === 'reject') return annotations.filter((a) => a.id !== id);
  return annotations.map((a) => (a.id === id ? { ...a, rating } : a));
}

export function addReply(annotations: LocatedAnnotation[], id: string, text: string): LocatedAnnotation[] {
  const t = text.trim();
  if (!t) return annotations;
  return annotations.map((a) =>
    a.id === id
      ? { ...a, replies: [...a.replies, { id: crypto.randomUUID(), text: t, createdAt: new Date().toISOString() }] }
      : a,
  );
}
