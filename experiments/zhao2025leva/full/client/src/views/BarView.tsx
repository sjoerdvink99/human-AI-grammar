import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { applyFilter } from "../../../shared/selection.ts";
import { H, HIGHLIGHT_COLOR, M, SELECT_COLOR, W, annotationBandHeight, drawAnnotations, type ViewProps } from "./common.ts";

export default function BarView({ data, selection, annotations, highlight, onSelect }: ViewProps) {
  const ref = useRef<SVGSVGElement>(null);
  const anns = annotations.map((a, i) => ({ ...a, n: i + 1 })).filter((a) => a.view === "bar");
  const band = annotationBandHeight(anns);

  useEffect(() => {
    const svg = d3.select(ref.current!);
    svg.selectAll("*").remove();
    const cities = Array.from(new Set(data.map((d) => d.city))).sort();
    const byCity = d3.group(data, (d) => d.city);
    const x = d3.scaleBand().domain(cities).range([M.left, W - M.right]).padding(0.25);
    const y = d3.scaleLinear().domain([0, d3.max(cities, (c) => byCity.get(c)!.length)! * 1.1]).nice().range([H - M.bottom, M.top]);
    const shade = d3.scaleSequential(d3.interpolateBlues).domain([2, 4.5]);
    svg.append("g").attr("transform", `translate(0,${H - M.bottom})`).call(d3.axisBottom(x)).attr("font-size", 10);
    svg.append("g").attr("transform", `translate(${M.left},0)`).call(d3.axisLeft(y).ticks(5)).attr("font-size", 10);
    svg.append("text").attr("transform", `translate(12,${H / 2}) rotate(-90)`).attr("text-anchor", "middle").attr("font-size", 11).attr("fill", "#444").text("reviews");

    const sel = selection ? new Set(selection.ids) : null;
    const hi = highlight ? new Set(highlight.ids) : null;
    const activeCities = selection?.filter.city ?? [];
    const g = svg.append("g");
    for (const c of cities) {
      const rows = byCity.get(c)!;
      const meanRating = d3.mean(rows, (r) => r.rating)!;
      g.append("rect")
        .attr("x", x(c)!)
        .attr("width", x.bandwidth())
        .attr("y", y(rows.length))
        .attr("height", y(0) - y(rows.length))
        .attr("fill", shade(meanRating))
        .attr("stroke", activeCities.includes(c) ? SELECT_COLOR : "#999")
        .attr("stroke-width", activeCities.includes(c) ? 2.5 : 0.5)
        .style("cursor", "pointer")
        .on("click", (ev: MouseEvent) => {
          const next = ev.shiftKey ? Array.from(new Set([...activeCities, c])) : [c];
          const filter = { city: next };
          onSelect({ view: "bar", kind: "category", description: `city ${next.join(", ")}`, filter, ids: applyFilter(data, filter) });
        })
        .append("title")
        .text(`${c}: ${rows.length} reviews, mean rating ${meanRating.toFixed(2)}`);
      g.append("text").attr("x", x(c)! + x.bandwidth() / 2).attr("y", y(rows.length) - 4).attr("text-anchor", "middle").attr("font-size", 10).attr("fill", "#333").text(meanRating.toFixed(1) + "★");
      if (sel) {
        const n = rows.filter((r) => sel.has(r.id)).length;
        g.append("rect").attr("x", x(c)! + x.bandwidth() * 0.25).attr("width", x.bandwidth() * 0.5).attr("y", y(n)).attr("height", y(0) - y(n)).attr("fill", SELECT_COLOR).attr("pointer-events", "none");
      }
      if (hi) {
        const n = rows.filter((r) => hi.has(r.id)).length;
        if (n) g.append("rect").attr("x", x(c)! + x.bandwidth() * 0.38).attr("width", x.bandwidth() * 0.24).attr("y", y(n)).attr("height", y(0) - y(n)).attr("fill", HIGHLIGHT_COLOR).attr("pointer-events", "none");
      }
    }
    const annG = svg.append("g");
    drawAnnotations(
      annG,
      anns,
      (a) => {
        const counts = d3.rollup(data.filter((r) => a.ids.includes(r.id)), (v) => v.length, (r) => r.city);
        const top = d3.greatest(counts, (e) => e[1]);
        if (!top) return null;
        return [x(top[0])! + x.bandwidth() / 2, y(byCity.get(top[0])!.length) - 18];
      },
      H,
    );
  }, [data, selection, annotations, highlight]);

  return <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H + band}`} />;
}
