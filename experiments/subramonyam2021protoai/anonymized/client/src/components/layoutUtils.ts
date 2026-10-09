// Helpers for [human compose] on r7 (spatial layout).
import type { Layout, Panel } from "../../../shared/types.ts";

export const overlaps = (a: Panel, b: Panel) =>
  a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;

/** Free position for a new w×h panel, scanning rows top-down. */
export function findSlot(layout: Layout, w: number, h: number): { col: number; row: number } {
  for (let row = 0; row < 100; row++)
    for (let col = 0; col + w <= layout.columns; col++) {
      const probe = { id: "", title: "", fields: null as any, col, row, w, h };
      if (!layout.panels.some((p) => overlaps(p, probe))) return { col, row };
    }
  return { col: 0, row: 0 };
}

/** Keep `fixedId` where it is and push any panel that overlaps downward until nothing overlaps. */
export function resolveCollisions(panels: Panel[], fixedId: string): Panel[] {
  const out = panels.map((p) => ({ ...p }));
  const fixed = out.find((p) => p.id === fixedId)!;
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 500) {
    changed = false;
    const ordered = [fixed, ...out.filter((p) => p !== fixed).sort((a, b) => a.row - b.row || a.col - b.col)];
    for (const a of ordered)
      for (const b of out) {
        if (a === b || b === fixed) continue;
        if (overlaps(a, b)) {
          b.row = a.row + a.h;
          changed = true;
        }
      }
  }
  return out;
}

export function movePanel(layout: Layout, id: string, col: number, row: number): Layout {
  const panels = layout.panels.map((p) => (p.id === id ? { ...p, col: Math.max(0, Math.min(col, layout.columns - p.w)), row: Math.max(0, row) } : p));
  return { ...layout, panels: resolveCollisions(panels, id) };
}

export function resizePanel(layout: Layout, id: string, dw: number, dh: number): Layout {
  const panels = layout.panels.map((p) => {
    if (p.id !== id) return p;
    const w = Math.max(1, Math.min(layout.columns - p.col, p.w + dw));
    const h = Math.max(1, Math.min(3, p.h + dh));
    return { ...p, w, h };
  });
  return { ...layout, panels: resolveCollisions(panels, id) };
}
