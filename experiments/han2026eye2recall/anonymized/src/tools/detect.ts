// tool_2 extract (r6* -> r7*): threshold scored patches, group into connected regions
import type { PatchFeature, RegionSelection } from "../types.ts";

export function describePosition(cx: number, cy: number): string {
  const v = cy < 1 / 3 ? "upper" : cy > 2 / 3 ? "lower" : "middle";
  const h = cx < 1 / 3 ? "left" : cx > 2 / 3 ? "right" : "center";
  if (v === "middle" && h === "center") return "center";
  if (v === "middle") return `middle ${h}`;
  return `${v} ${h}`;
}

export function extractRegions(patches: PatchFeature[], threshold = 0.5, minPatches = 3): RegionSelection[] {
  const key = (c: number, r: number) => `${c},${r}`;
  const hot = new Map<string, PatchFeature>();
  for (const p of patches) if ((p.score ?? 0) >= threshold) hot.set(key(p.col, p.row), p);
  const seen = new Set<string>();
  const comps: PatchFeature[][] = [];
  for (const [k, p] of hot) {
    if (seen.has(k)) continue;
    const comp: PatchFeature[] = [];
    const stack = [p];
    seen.add(k);
    while (stack.length) {
      const q = stack.pop()!;
      comp.push(q);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nk = key(q.col + dc, q.row + dr);
        const n = hot.get(nk);
        if (n && !seen.has(nk)) {
          seen.add(nk);
          stack.push(n);
        }
      }
    }
    if (comp.length >= minPatches) comps.push(comp);
  }
  comps.sort((a, b) => b.length - a.length);
  return comps.map((comp, i) => {
    const x0 = Math.min(...comp.map((p) => p.x));
    const y0 = Math.min(...comp.map((p) => p.y));
    const x1 = Math.max(...comp.map((p) => p.x + p.w));
    const y1 = Math.max(...comp.map((p) => p.y + p.h));
    const scores = comp.map((p) => p.score ?? 0);
    const area = comp.reduce((s, p) => s + p.w * p.h, 0);
    return {
      index: i + 1,
      x: x0,
      y: y0,
      w: x1 - x0,
      h: y1 - y0,
      areaFraction: area,
      meanScore: scores.reduce((a, b) => a + b, 0) / scores.length,
      maxScore: Math.max(...scores),
      position: describePosition((x0 + x1) / 2, (y0 + y1) / 2),
    };
  });
}
