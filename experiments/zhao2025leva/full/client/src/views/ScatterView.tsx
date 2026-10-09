import { useEffect, useMemo, useRef } from "react";
import * as d3 from "d3";
import { applyFilter } from "../../../shared/selection.ts";
import { CATEGORY_COLORS, H, HIGHLIGHT_COLOR, M, W, annotationBandHeight, centroid, drawAnnotations, type ViewProps } from "./common.ts";

export default function ScatterView({ data, selection, annotations, highlight, onSelect }: ViewProps) {
  const ref = useRef<SVGSVGElement>(null);
  const anns = annotations.map((a, i) => ({ ...a, n: i + 1 })).filter((a) => a.view === "scatter");
  const band = annotationBandHeight(anns);
  const jitter = useMemo(() => new Map(data.map((r) => [r.id, ((r.id * 9301 + 49297) % 233280) / 233280 - 0.5])), [data]);

  useEffect(() => {
    const svg = d3.select(ref.current!);
    svg.selectAll("*").remove();
    const x = d3.scaleLinear().domain([0, d3.max(data, (d) => d.price)! * 1.05]).nice().range([M.left, W - M.right]);
    const y = d3.scaleLinear().domain([0.7, 5.3]).range([H - M.bottom, M.top]);
    const px = (id: number) => {
      const r = data.find((d) => d.id === id)!;
      return [x(r.price), y(r.rating + jitter.get(r.id)! * 0.35)] as [number, number];
    };
    svg.append("g").attr("transform", `translate(0,${H - M.bottom})`).call(d3.axisBottom(x).ticks(6)).attr("font-size", 10);
    svg.append("g").attr("transform", `translate(${M.left},0)`).call(d3.axisLeft(y).ticks(5)).attr("font-size", 10);
    svg.append("text").attr("x", (W + M.left) / 2).attr("y", H - 4).attr("text-anchor", "middle").attr("font-size", 11).attr("fill", "#444").text("price (EUR / night)");
    svg.append("text").attr("transform", `translate(12,${H / 2}) rotate(-90)`).attr("text-anchor", "middle").attr("font-size", 11).attr("fill", "#444").text("rating");

    const sel = selection ? new Set(selection.ids) : null;
    const hi = highlight ? new Set(highlight.ids) : null;
    // legend
    Object.entries(CATEGORY_COLORS).forEach(([k, c], i) => {
      const g = svg.append("g").attr("transform", `translate(${W - M.right - 70},${M.top + i * 14})`);
      g.append("circle").attr("r", 4).attr("fill", c);
      g.append("text").attr("x", 8).attr("dy", 4).attr("font-size", 10).attr("fill", "#333").text(k);
    });
    svg
      .append("g")
      .selectAll("circle")
      .data(data)
      .join("circle")
      .attr("cx", (d) => px(d.id)[0])
      .attr("cy", (d) => px(d.id)[1])
      .attr("r", (d) => (hi?.has(d.id) ? 5 : 3.2))
      .attr("fill", (d) => CATEGORY_COLORS[d.category])
      .attr("fill-opacity", (d) => (sel && !sel.has(d.id) ? 0.12 : 0.85))
      .attr("stroke", (d) => (hi?.has(d.id) ? HIGHLIGHT_COLOR : "none"))
      .attr("stroke-width", 1.5)
      .append("title")
      .text((d) => `#${d.id} ${d.hotel}, ${d.city}\n€${d.price} · ${d.rating}★`);

    const brush = d3
      .brush()
      .extent([[M.left, M.top], [W - M.right, H - M.bottom]])
      .on("end", (ev: d3.D3BrushEvent<unknown>) => {
        if (!ev.sourceEvent) return;
        if (!ev.selection) return;
        const [[x0, y0], [x1, y1]] = ev.selection as [[number, number], [number, number]];
        const price: [number, number] = [Math.round(x.invert(x0)), Math.round(x.invert(x1))];
        const rating: [number, number] = [Math.round(y.invert(y1) * 2) / 2, Math.round(y.invert(y0) * 2) / 2];
        const filter = { price, rating };
        onSelect({ view: "scatter", kind: "brush", description: `price €${price[0]}–${price[1]} and rating ${rating[0]}–${rating[1]}`, filter, ids: applyFilter(data, filter) });
      });
    svg.append("g").attr("class", "brush").call(brush);

    const annG = svg.append("g");
    drawAnnotations(annG, anns, (a) => centroid(a.ids.filter((id) => data.some((d) => d.id === id)).map(px)), H);
  }, [data, selection, annotations, highlight]);

  return <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H + band}`} />;
}
