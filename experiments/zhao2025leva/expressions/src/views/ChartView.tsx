// views: artifact visual — one coordinated d3 chart. All styling is inline attributes,
// so serialized SVG snapshots (screenshots) render standalone.
import { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import type { Dataset, Selection, SourceLocation, ViewSpec } from '../types';

const W = 440, H = 290, M = { t: 14, r: 14, b: 40, l: 52 };
export const C = { base: '#5b7fa6', dim: '#c9d1db', sel: '#1d4ed8', hl: '#f59e0b' };

interface Props {
  view: ViewSpec;
  data: Dataset;
  selectedRows: Set<number> | null;
  selection: Selection | null;
  highlighted: Set<number> | undefined;
  locations: SourceLocation[];
  onSelect: (sel: Omit<Selection, 'id' | 'mode'> | null) => void;
}

export function ChartView({ view, data, selectedRows, selection, highlighted, locations, onSelect }: Props) {
  const ref = useRef<SVGSVGElement>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    const svg = d3.select(ref.current!);
    svg.selectAll('*').remove();
    svg.append('rect').attr('width', W).attr('height', H).attr('fill', '#ffffff');
    const g = svg.append('g');
    const iw = W - M.l - M.r, ih = H - M.t - M.b;
    const rows = data.rows.map((r, i) => ({ r, i }));
    const hasSel = !!selectedRows;
    const isSel = (i: number) => !hasSel || selectedRows!.has(i);
    const axisStyle = (sel: d3.Selection<SVGGElement, unknown, null, undefined>) => {
      sel.selectAll('text').attr('fill', '#475569').attr('font-size', 10).attr('font-family', 'system-ui, sans-serif');
      sel.selectAll('path,line').attr('stroke', '#94a3b8');
    };
    const label = (text: string, x: number, y: number, rotate = false) =>
      svg.append('text').text(text).attr('x', x).attr('y', y).attr('text-anchor', 'middle').attr('font-size', 11)
        .attr('font-family', 'system-ui, sans-serif').attr('fill', '#334155')
        .attr('transform', rotate ? `rotate(-90, ${x}, ${y})` : null);
    const myLocs = locations.filter((l) => l.viewId === view.id);

    if (view.type === 'scatter' && view.y) {
      const xf = view.x, yf = view.y;
      const pts = rows.filter(({ r }) => typeof r[xf] === 'number' && typeof r[yf] === 'number');
      const x = d3.scaleLinear().domain(d3.extent(pts, (d) => d.r[xf] as number) as [number, number]).nice().range([M.l, M.l + iw]);
      const y = d3.scaleLinear().domain(d3.extent(pts, (d) => d.r[yf] as number) as [number, number]).nice().range([M.t + ih, M.t]);
      g.append('g').attr('transform', `translate(0,${M.t + ih})`).call(d3.axisBottom(x).ticks(6)).call(axisStyle);
      g.append('g').attr('transform', `translate(${M.l},0)`).call(d3.axisLeft(y).ticks(6)).call(axisStyle);
      label(xf, M.l + iw / 2, H - 6);
      label(yf, 12, M.t + ih / 2, true);
      // source-location bands
      for (const l of myLocs) if (l.range) {
        if (l.field === xf) g.append('rect').attr('x', x(l.range[0])).attr('width', Math.max(2, x(l.range[1]) - x(l.range[0]))).attr('y', M.t).attr('height', ih).attr('fill', C.hl).attr('fill-opacity', 0.12);
        if (l.field === yf) g.append('rect').attr('y', y(l.range[1])).attr('height', Math.max(2, y(l.range[0]) - y(l.range[1]))).attr('x', M.l).attr('width', iw).attr('fill', C.hl).attr('fill-opacity', 0.12);
      }
      const sorted = [...pts].sort((a, b) => Number(isSel(a.i)) - Number(isSel(b.i)));
      g.append('g').selectAll('circle').data(sorted).join('circle')
        .attr('cx', (d) => x(d.r[xf] as number)).attr('cy', (d) => y(d.r[yf] as number)).attr('r', 3)
        .attr('fill', (d) => (hasSel ? (isSel(d.i) ? C.sel : C.dim) : C.base)).attr('fill-opacity', 0.75)
        .attr('stroke', (d) => (highlighted?.has(d.i) ? C.hl : 'none')).attr('stroke-width', 1.6);
      const brush = d3.brush().extent([[M.l, M.t], [M.l + iw, M.t + ih]]).on('end', (ev) => {
        if (!ev.sourceEvent) return;
        if (!ev.selection) { onSelectRef.current(null); return; }
        const [[x0, y0], [x1, y1]] = ev.selection as [[number, number], [number, number]];
        onSelectRef.current({ viewId: view.id, kind: 'brush', ranges: { [xf]: [x.invert(x0), x.invert(x1)], [yf]: [y.invert(y1), y.invert(y0)] }, categories: {} });
      });
      const bg = svg.append('g').attr('class', 'brush').call(brush);
      bg.selectAll('.selection').attr('fill', C.sel).attr('fill-opacity', 0.08).attr('stroke', C.sel);
      if (selection?.viewId === view.id && selection.ranges[xf] && selection.ranges[yf]) {
        const [a, b] = selection.ranges[xf], [c, d] = selection.ranges[yf];
        bg.call(brush.move, [[x(a), y(d)], [x(b), y(c)]]);
      }
    }

    if (view.type === 'histogram') {
      const f = view.x;
      const vals = rows.filter(({ r }) => typeof r[f] === 'number');
      const x = d3.scaleLinear().domain(d3.extent(vals, (d) => d.r[f] as number) as [number, number]).nice().range([M.l, M.l + iw]);
      const bins = d3.bin<{ r: (typeof rows)[0]['r']; i: number }, number>().value((d) => d.r[f] as number).domain(x.domain() as [number, number]).thresholds(x.ticks(20))(vals);
      const y = d3.scaleLinear().domain([0, d3.max(bins, (b) => b.length) || 1]).nice().range([M.t + ih, M.t]);
      g.append('g').attr('transform', `translate(0,${M.t + ih})`).call(d3.axisBottom(x).ticks(6)).call(axisStyle);
      g.append('g').attr('transform', `translate(${M.l},0)`).call(d3.axisLeft(y).ticks(5)).call(axisStyle);
      label(f, M.l + iw / 2, H - 6);
      label('count', 12, M.t + ih / 2, true);
      for (const l of myLocs) if (l.range && l.field === f)
        g.append('rect').attr('x', x(l.range[0])).attr('width', Math.max(2, x(l.range[1]) - x(l.range[0]))).attr('y', M.t).attr('height', ih).attr('fill', C.hl).attr('fill-opacity', 0.12);
      const bw = (b: d3.Bin<unknown, number>) => Math.max(0, x(b.x1!) - x(b.x0!) - 1);
      g.append('g').selectAll('rect').data(bins).join('rect')
        .attr('x', (b) => x(b.x0!) + 0.5).attr('width', bw).attr('y', (b) => y(b.length)).attr('height', (b) => y(0) - y(b.length))
        .attr('fill', hasSel ? C.dim : C.base);
      if (hasSel) g.append('g').selectAll('rect').data(bins).join('rect')
        .attr('x', (b) => x(b.x0!) + 0.5).attr('width', bw)
        .attr('y', (b) => y(b.filter((d) => isSel(d.i)).length)).attr('height', (b) => y(0) - y(b.filter((d) => isSel(d.i)).length))
        .attr('fill', C.sel);
      if (highlighted?.size) g.append('g').selectAll('rect').data(bins.filter((b) => b.some((d) => highlighted.has(d.i)))).join('rect')
        .attr('x', (b) => x(b.x0!) + 0.5).attr('width', bw).attr('y', (b) => y(b.length)).attr('height', (b) => y(0) - y(b.length))
        .attr('fill', 'none').attr('stroke', C.hl).attr('stroke-width', 2);
      const brush = d3.brushX().extent([[M.l, M.t], [M.l + iw, M.t + ih]]).on('end', (ev) => {
        if (!ev.sourceEvent) return;
        if (!ev.selection) { onSelectRef.current(null); return; }
        const [x0, x1] = ev.selection as [number, number];
        onSelectRef.current({ viewId: view.id, kind: 'brush', ranges: { [f]: [x.invert(x0), x.invert(x1)] }, categories: {} });
      });
      const bg = svg.append('g').attr('class', 'brush').call(brush);
      bg.selectAll('.selection').attr('fill', C.sel).attr('fill-opacity', 0.08).attr('stroke', C.sel);
      if (selection?.viewId === view.id && selection.ranges[f]) bg.call(brush.move, selection.ranges[f].map(x) as [number, number]);
    }

    if (view.type === 'bar') {
      const f = view.x;
      const groups = d3.rollups(rows, (v) => v, (d) => String(d.r[f])).sort((a, b) => b[1].length - a[1].length).slice(0, 20);
      const x = d3.scaleBand().domain(groups.map((d) => d[0])).range([M.l, M.l + iw]).padding(0.2);
      const y = d3.scaleLinear().domain([0, d3.max(groups, (d) => d[1].length) || 1]).nice().range([M.t + ih, M.t]);
      g.append('g').attr('transform', `translate(0,${M.t + ih})`).call(d3.axisBottom(x)).call(axisStyle);
      g.append('g').attr('transform', `translate(${M.l},0)`).call(d3.axisLeft(y).ticks(5)).call(axisStyle);
      label(f, M.l + iw / 2, H - 6);
      label('count', 12, M.t + ih / 2, true);
      const chosen = selection?.viewId === view.id ? selection.categories[f] ?? [] : [];
      const bars = g.append('g').selectAll('g').data(groups).join('g').style('cursor', 'pointer')
        .on('click', (ev: MouseEvent, d) => {
          ev.stopPropagation();
          const next = ev.shiftKey ? (chosen.includes(d[0]) ? chosen.filter((c) => c !== d[0]) : [...chosen, d[0]]) : [d[0]];
          onSelectRef.current(next.length ? { viewId: view.id, kind: 'categories', ranges: {}, categories: { [f]: next } } : null);
        });
      bars.append('rect').attr('x', (d) => x(d[0])!).attr('width', x.bandwidth()).attr('y', (d) => y(d[1].length)).attr('height', (d) => y(0) - y(d[1].length))
        .attr('fill', hasSel ? C.dim : C.base)
        .attr('stroke', (d) => (chosen.includes(d[0]) ? C.sel : 'none')).attr('stroke-width', 2);
      if (hasSel) bars.append('rect').attr('x', (d) => x(d[0])!).attr('width', x.bandwidth())
        .attr('y', (d) => y(d[1].filter((e) => isSel(e.i)).length)).attr('height', (d) => y(0) - y(d[1].filter((e) => isSel(e.i)).length)).attr('fill', C.sel);
      bars.filter((d) => d[1].some((e) => !!highlighted?.has(e.i)))
        .append('rect').attr('x', (d) => x(d[0])! - 2).attr('width', x.bandwidth() + 4).attr('y', (d) => y(d[1].length) - 2).attr('height', (d) => y(0) - y(d[1].length) + 2)
        .attr('fill', 'none').attr('stroke', C.hl).attr('stroke-width', 2.5);
      bars.append('title').text((d) => `${d[0]}: ${d[1].length}`);
      svg.on('dblclick', () => onSelectRef.current(null));
    }

    // notes for source locations
    myLocs.forEach((l, k) => svg.append('text').text(`● ${l.note}`.slice(0, 70)).attr('x', W - M.r).attr('y', M.t + 10 + k * 13)
      .attr('text-anchor', 'end').attr('font-size', 10).attr('font-family', 'system-ui, sans-serif').attr('fill', '#b45309'));
  }, [view, data, selectedRows, selection, highlighted, locations]);

  return <svg ref={ref} data-view-svg={view.id} viewBox={`0 0 ${W} ${H}`} width={W} height={H} style={{ width: '100%', height: 'auto' }} />;
}
