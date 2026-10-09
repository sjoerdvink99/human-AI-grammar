import { useEffect, useRef } from "react";
import * as d3 from "d3";
import { applyFilter } from "../../../shared/selection.ts";
import { H, HIGHLIGHT_COLOR, M, SELECT_COLOR, W, annotationBandHeight, drawAnnotations, type ViewProps } from "./common.ts";

const month = (d: string) => d.slice(0, 7);

export default function TimelineView({ data, selection, annotations, highlight, onSelect }: ViewProps) {
  const ref = useRef<SVGSVGElement>(null);
  const anns = annotations.map((a, i) => ({ ...a, n: i + 1 })).filter((a) => a.view === "timeline");
  const band = annotationBandHeight(anns);

  useEffect(() => {
    const svg = d3.select(ref.current!);
    svg.selectAll("*").remove();
    const months = d3.timeMonths(new Date(Date.UTC(2023, 0, 1)), new Date(Date.UTC(2025, 0, 1))).map((m) => m.toISOString().slice(0, 7));
    const byMonth = d3.group(data, (d) => month(d.date));
    const x = d3.scaleBand().domain(months).range([M.left, W - M.right]).padding(0.15);
    const y = d3.scaleLinear().domain([0, d3.max(months, (m) => byMonth.get(m)?.length ?? 0)! * 1.15]).nice().range([H - M.bottom, M.top]);
    const yR = d3.scaleLinear().domain([1, 5]).range([H - M.bottom, M.top]);
    svg
      .append("g")
      .attr("transform", `translate(0,${H - M.bottom})`)
      .call(d3.axisBottom(x).tickValues(months.filter((_, i) => i % 3 === 0)).tickFormat((m) => (m as string).replace("-", "/")))
      .attr("font-size", 9);
    svg.append("g").attr("transform", `translate(${M.left},0)`).call(d3.axisLeft(y).ticks(4)).attr("font-size", 10);
    svg.append("g").attr("transform", `translate(${W - M.right},0)`).call(d3.axisRight(yR).ticks(4)).attr("font-size", 10).attr("color", "#1d6fb8");
    svg.append("text").attr("transform", `translate(12,${H / 2}) rotate(-90)`).attr("text-anchor", "middle").attr("font-size", 11).attr("fill", "#444").text("reviews");
    svg.append("text").attr("transform", `translate(${W - 6},${H / 2}) rotate(90)`).attr("text-anchor", "middle").attr("font-size", 11).attr("fill", "#1d6fb8").text("mean rating");

    const sel = selection ? new Set(selection.ids) : null;
    const hi = highlight ? new Set(highlight.ids) : null;
    const g = svg.append("g");
    for (const m of months) {
      const rows = byMonth.get(m) ?? [];
      g.append("rect").attr("x", x(m)!).attr("width", x.bandwidth()).attr("y", y(rows.length)).attr("height", y(0) - y(rows.length)).attr("fill", "#cfd8e3");
      if (sel) {
        const n = rows.filter((r) => sel.has(r.id)).length;
        g.append("rect").attr("x", x(m)!).attr("width", x.bandwidth()).attr("y", y(n)).attr("height", y(0) - y(n)).attr("fill", SELECT_COLOR).attr("fill-opacity", 0.85);
      }
      if (hi) {
        const n = rows.filter((r) => hi.has(r.id)).length;
        if (n) g.append("rect").attr("x", x(m)! + x.bandwidth() * 0.3).attr("width", x.bandwidth() * 0.4).attr("y", y(n)).attr("height", y(0) - y(n)).attr("fill", HIGHLIGHT_COLOR);
      }
    }
    const line = d3
      .line<string>()
      .defined((m) => (byMonth.get(m)?.length ?? 0) > 0)
      .x((m) => x(m)! + x.bandwidth() / 2)
      .y((m) => yR(d3.mean(byMonth.get(m)!, (r) => r.rating)!));
    svg.append("path").datum(months).attr("d", line).attr("fill", "none").attr("stroke", "#1d6fb8").attr("stroke-width", 1.8);

    const brush = d3
      .brushX()
      .extent([[M.left, M.top], [W - M.right, H - M.bottom]])
      .on("end", (ev: d3.D3BrushEvent<unknown>) => {
        if (!ev.sourceEvent || !ev.selection) return;
        const [x0, x1] = ev.selection as [number, number];
        const inRange = months.filter((m) => x(m)! + x.bandwidth() >= x0 && x(m)! <= x1);
        if (!inRange.length) return;
        const first = inRange[0];
        const last = inRange[inRange.length - 1];
        const filter = { date: [`${first}-01`, `${last}-31`] as [string, string] };
        onSelect({ view: "timeline", kind: "range", description: `stays from ${first} to ${last}`, filter, ids: applyFilter(data, filter) });
      });
    svg.append("g").attr("class", "brush").call(brush);

    const annG = svg.append("g");
    drawAnnotations(
      annG,
      anns,
      (a) => {
        const ms = data.filter((r) => a.ids.includes(r.id)).map((r) => month(r.date)).sort();
        if (!ms.length) return null;
        const m = ms[Math.floor(ms.length / 2)];
        return [x(m)! + x.bandwidth() / 2, M.top + 8];
      },
      H,
    );
  }, [data, selection, annotations, highlight]);

  return <svg ref={ref} className="chart" viewBox={`0 0 ${W} ${H + band}`} />;
}
