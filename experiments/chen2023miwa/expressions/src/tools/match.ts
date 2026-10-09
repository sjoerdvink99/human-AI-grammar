// Process 2 — tool_1 match: description_entity -> matched_elements (on webpage)
//             tool_1 translate: matched_elements -> highlighted_view
import type { Entity, MatchedElements } from '../types';

export function matchEntity(doc: Document, entity: Entity): MatchedElements {
  let els: Element[] = [];
  try {
    els = Array.from(doc.querySelectorAll(entity.selector));
  } catch {
    els = [];
  }
  return {
    selector: entity.selector,
    count: els.length,
    rects: els.map((e) => {
      const r = e.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    }),
  };
}

export const HIGHLIGHT = {
  hover: '__hx-hover',
  picked: '__hx-picked',
  match: '__hx-match',
  current: '__hx-current',
} as const;

export function clearHighlight(doc: Document | null, cls: string) {
  doc?.querySelectorAll('.' + cls).forEach((e) => e.classList.remove(cls));
}

/** Draws the matched elements as outlines on the page and scrolls to the first. */
export function highlightMatches(doc: Document, matched: MatchedElements) {
  clearHighlight(doc, HIGHLIGHT.match);
  let els: Element[] = [];
  try {
    els = Array.from(doc.querySelectorAll(matched.selector));
  } catch {
    /* invalid selector: nothing to highlight */
  }
  els.forEach((e) => e.classList.add(HIGHLIGHT.match));
  els[0]?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}
