// Left-to-right tree layout for the visual outline.
import type { Outline } from "./types";

export const NODE_W = 210;
export const NODE_H = 78;
export const GAP_X = 50;
export const GAP_Y = 14;

export interface Placed {
  id: string;
  x: number;
  y: number;
}

export function layoutOutline(o: Outline): { placed: Record<string, Placed>; width: number; height: number } {
  const placed: Record<string, Placed> = {};
  let nextRow = 0;
  let maxDepth = 0;
  const visit = (id: string, d: number): number => {
    const n = o.nodes[id];
    if (!n) return 0;
    maxDepth = Math.max(maxDepth, d);
    const kids = n.children.filter((c) => o.nodes[c]);
    let row: number;
    if (!kids.length) row = nextRow++;
    else {
      const rows = kids.map((c) => visit(c, d + 1));
      row = (rows[0] + rows[rows.length - 1]) / 2;
    }
    placed[id] = { id, x: d * (NODE_W + GAP_X), y: row * (NODE_H + GAP_Y) };
    return row;
  };
  for (const r of o.roots) {
    visit(r, 0);
    nextRow += 0.4; // a little space between separate trees
  }
  return {
    placed,
    width: (maxDepth + 1) * (NODE_W + GAP_X),
    height: Math.max(1, nextRow) * (NODE_H + GAP_Y),
  };
}
