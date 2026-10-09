// tool_2 compose: pieces_1* -> segments_1* (groups of related regions to be coloured alike).
import type { Piece, UsedColor } from './extract';
import type { RGB } from '../../shared/color';

export interface Segment {
  id: number;
  pieceIds: number[];
  /** mean distance of the pieces from the mandala centre */
  r: number;
  area: number;
  /** colour the user already gave (some of) this group, if any */
  userColor: RGB | null;
}

/**
 * Mandalas are rotationally symmetric, so pieces at the same distance from the centre with a similar size
 * belong to the same motif and are grouped into one segment.
 */
export function composeSegments(pieces: Piece[], center: [number, number], usedColors: UsedColor[] = []): Segment[] {
  const withR = pieces.map((p) => ({ p, r: Math.hypot(p.cx - center[0], p.cy - center[1]) }));
  const maxR = Math.max(1, ...withR.map((x) => x.r));
  const rTol = Math.max(3, maxR * 0.025);
  withR.sort((a, b) => a.r - b.r);
  const groups: { items: typeof withR; r: number; area: number }[] = [];
  for (const it of withR) {
    const g = groups.find((g) => Math.abs(g.r - it.r) < rTol && it.p.area / g.area > 0.7 && it.p.area / g.area < 1.43);
    if (g) {
      g.items.push(it);
      g.r = g.items.reduce((s, x) => s + x.r, 0) / g.items.length;
      g.area = g.items.reduce((s, x) => s + x.p.area, 0) / g.items.length;
    } else groups.push({ items: [it], r: it.r, area: it.p.area });
  }
  return groups.map((g, id) => {
    const pieceIds = g.items.map((x) => x.p.id);
    // majority used colour among the coloured pieces of the group
    let userColor: RGB | null = null, best = 0;
    for (const u of usedColors) {
      const n = u.pieceIds.filter((pid) => pieceIds.includes(pid)).length;
      if (n > best) { best = n; userColor = u.rgb; }
    }
    return { id, pieceIds, r: g.r, area: g.items.reduce((s, x) => s + x.p.area, 0), userColor };
  });
}
