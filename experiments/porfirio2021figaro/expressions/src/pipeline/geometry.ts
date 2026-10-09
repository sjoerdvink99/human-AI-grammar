import type { Layout, Point } from '../types';

export const FLOOR = 'floor';

/** Name of the region containing p, or 'floor'. Later regions are on top. */
export function regionAt(layout: Layout, p: Point): string {
  for (let i = layout.regions.length - 1; i >= 0; i--) {
    const r = layout.regions[i];
    if (p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return r.name;
  }
  return FLOOR;
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

let counter = 0;
export function uid(prefix: string): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}
