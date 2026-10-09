// tool_5: match narration segments to scene-graph nodes, and execute the bound timeline as an animated chart.
import type { AnimatedChart, AudioClip, BoundSegment, Bounds, SceneGraph, Segment, Timing } from "../../shared/types.js";

const norm = (v: unknown) => String(v ?? "").trim().toLowerCase();

function union(bs: Bounds[]): Bounds | null {
  if (!bs.length) return null;
  return bs.reduce((a, b) => ({ x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1), x2: Math.max(a.x2, b.x2), y2: Math.max(a.y2, b.y2) }));
}

/** r23 + r24 → r25 */
export function tool5Match(segments: Segment[], graph: SceneGraph): BoundSegment[] {
  const dataNodes = graph.nodes.filter((n) => n.datum && n.role === "mark");
  return segments.map((seg, index) => {
    const values = new Set(seg.target.values.map(norm));
    let hits = values.size ? dataNodes.filter((n) => values.has(norm(n.datum![seg.target.field]))) : [];
    if (!hits.length && values.size) hits = dataNodes.filter((n) => Object.values(n.datum!).some((v) => values.has(norm(v))));
    // Lines/areas are one item for the whole series: fall back to the whole mark when targeting all data.
    if (!hits.length && !values.size) hits = graph.nodes.filter((n) => n.role === "mark" && !n.datum);
    return { ...seg, index, nodeIds: hits.map((h) => h.id), bounds: union(hits.map((h) => h.bounds)) };
  });
}

/** r25 + r26 + r27 → r28 */
export function tool5Execute(svg: string, graph: SceneGraph, bound: BoundSegment[], audio: AudioClip[], timings: Timing[]): AnimatedChart {
  const timeline = bound.map((b) => {
    const t = timings.find((x) => x.index === b.index)!;
    return {
      index: b.index,
      start: t.start,
      duration: t.duration,
      animation: b.animation,
      text: b.text,
      note: b.note,
      bounds: b.bounds,
      audioUrl: audio.find((a) => a.index === b.index)?.url ?? "",
    };
  });
  const lastT = timeline[timeline.length - 1];
  return { svg, width: graph.width, height: graph.height, total: lastT ? lastT.start + lastT.duration : 0, timeline };
}
