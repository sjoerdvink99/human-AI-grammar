import * as d3 from "d3";
import type { Annotation, Review, Selection, ViewId } from "../../../shared/types.ts";

export interface ViewProps {
  data: Review[];
  selection: Selection | null;
  /** labels attached to views (P2/P3 annotations) */
  annotations: Annotation[];
  /** highlighted_views: source rows from P4 */
  highlight: { ids: number[]; view: ViewId } | null;
  onSelect: (sel: Selection | null) => void;
}

export const CATEGORY_COLORS: Record<string, string> = { Budget: "#2a9d8f", Midscale: "#e9a23b", Luxury: "#7b4fbf" };
export const SELECT_COLOR = "#e4572e";
export const HIGHLIGHT_COLOR = "#111";
export const W = 460;
export const H = 280;
export const M = { top: 16, right: 40, bottom: 34, left: 44 };

const ANN_LINE = 15;

function wrap(text: string, max = 78): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > max) {
      lines.push(cur.trim());
      cur = w;
    } else cur += " " + w;
  }
  if (cur.trim()) lines.push(cur.trim());
  if (lines.length > 5) return [...lines.slice(0, 4), lines[4] + " …"];
  return lines;
}

/** Height of the annotation band below the chart, so the SVG viewBox can grow. */
export function annotationBandHeight(anns: Annotation[]): number {
  if (!anns.length) return 0;
  return 8 + anns.reduce((h, a) => h + wrap(a.text).length * ANN_LINE + 4, 0);
}

/**
 * Draw numbered badges at anchor positions and the annotation texts in a band under the chart,
 * inside the SVG so screenshots include them.
 */
export function drawAnnotations(
  g: d3.Selection<SVGGElement, unknown, null, undefined>,
  anns: Annotation[],
  anchor: (a: Annotation) => [number, number] | null,
  y0: number,
) {
  g.selectAll("*").remove();
  let y = y0 + 8;
  anns.forEach((a, i) => {
    const num = a.n ?? i + 1;
    const color = a.source === "answer" ? HIGHLIGHT_COLOR : a.source === "question" ? "#1d6fb8" : SELECT_COLOR;
    const p = anchor(a);
    if (p) {
      const b = g.append("g").attr("transform", `translate(${p[0]},${p[1]})`);
      b.append("circle").attr("r", 9).attr("fill", color).attr("stroke", "#fff").attr("stroke-width", 1.5);
      b.append("text").attr("text-anchor", "middle").attr("dy", 4).attr("font-size", 11).attr("font-weight", 700).attr("fill", "#fff").text(num);
    }
    const lines = wrap(a.text);
    g.append("circle").attr("cx", 12).attr("cy", y + 6).attr("r", 7).attr("fill", color);
    g.append("text").attr("x", 12).attr("y", y + 10).attr("text-anchor", "middle").attr("font-size", 10).attr("font-weight", 700).attr("fill", "#fff").text(num);
    lines.forEach((l, k) => {
      g.append("text").attr("x", 26).attr("y", y + 10 + k * ANN_LINE).attr("font-size", 11).attr("fill", "#222").text(l);
    });
    y += lines.length * ANN_LINE + 4;
  });
}

export function centroid(points: [number, number][]): [number, number] | null {
  if (!points.length) return null;
  return [d3.mean(points, (p) => p[0])!, d3.mean(points, (p) => p[1])!];
}

export const viewTitle: Record<ViewId, string> = {
  scatter: "Price vs. rating",
  bar: "Reviews per city",
  timeline: "Monthly reviews and mean rating",
  table: "Review texts",
};
