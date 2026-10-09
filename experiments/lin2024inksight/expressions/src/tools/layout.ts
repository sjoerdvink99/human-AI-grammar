import { scaleBand, scaleLinear, scalePoint } from 'd3-scale';
import type { ChartSpec, MarkGeom, Row } from '../types';

export const PALETTE = ['#2f6fdf', '#e0702b', '#1f9d74', '#b04fc7', '#c9a227'];

export interface Layout {
  width: number;
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
  innerWidth: number;
  innerHeight: number;
  xTicks: { pos: number; label: string }[];
  yTicks: { pos: number; label: string }[];
  y: (v: number) => number;
  marks: MarkGeom[];
  series: string[];
  seriesOf: (row: Row) => string;
  bandwidth: number;
}

export function isOrdered(spec: ChartSpec): boolean {
  return spec.mark !== 'point';
}

export function seriesKey(spec: ChartSpec, row: Row): string {
  return spec.color ? String(row[spec.color.field]) : '';
}

/** deterministic chart layout shared by the renderer and the sketch → data tools */
export function computeLayout(spec: ChartSpec, width = 640, height = 400): Layout {
  const margin = { top: 16, right: spec.color ? 110 : 20, bottom: 48, left: 60 };
  const iw = width - margin.left - margin.right;
  const ih = height - margin.top - margin.bottom;
  const xs = spec.data.map((r) => r[spec.x.field]);
  const ys = spec.data.map((r) => Number(r[spec.y.field]));

  const ymin = Math.min(...ys);
  const ymax = Math.max(...ys);
  const yDomain = spec.mark === 'point' ? [ymin, ymax] : [Math.min(0, ymin), Math.max(0, ymax)];
  const y = scaleLinear().domain(yDomain).nice().range([ih, 0]);

  let xPos: (v: string | number) => number;
  let bandwidth = 0;
  let xTicks: { pos: number; label: string }[];
  if (spec.x.type === 'nominal') {
    const domain = [...new Set(xs.map(String))];
    if (spec.mark === 'bar') {
      const b = scaleBand<string>().domain(domain).range([0, iw]).padding(0.2);
      bandwidth = b.bandwidth();
      xPos = (v) => (b(String(v)) ?? 0) + bandwidth / 2;
    } else {
      const p = scalePoint<string>().domain(domain).range([0, iw]).padding(0.5);
      xPos = (v) => p(String(v)) ?? 0;
    }
    xTicks = domain.map((d) => ({ pos: xPos(d), label: d }));
  } else {
    const nums = xs.map(Number);
    const lin = scaleLinear()
      .domain([Math.min(...nums), Math.max(...nums)])
      .nice()
      .range([0, iw]);
    xPos = (v) => lin(Number(v));
    xTicks = lin.ticks(8).map((t) => ({ pos: lin(t), label: String(t) }));
  }

  const marks: MarkGeom[] = spec.data.map((r, index) => {
    const cx = xPos(r[spec.x.field]);
    const cy = y(Number(r[spec.y.field]));
    if (spec.mark === 'bar') {
      const y0 = Math.min(cy, y(0));
      const y1 = Math.max(cy, y(0));
      return { index, cx, cy, x0: cx - bandwidth / 2, x1: cx + bandwidth / 2, y0, y1 };
    }
    return { index, cx, cy, x0: cx, x1: cx, y0: cy, y1: cy };
  });

  const series = spec.color ? [...new Set(spec.data.map((r) => String(r[spec.color!.field])))] : [''];
  return {
    width,
    height,
    margin,
    innerWidth: iw,
    innerHeight: ih,
    xTicks,
    yTicks: y.ticks(6).map((t) => ({ pos: y(t), label: String(t) })),
    y,
    marks,
    series,
    seriesOf: (row) => seriesKey(spec, row),
    bandwidth,
  };
}

/** human-readable label for one row, e.g. "Mar" or "Oslo, Mar" or "car EU-3" */
export function rowLabel(spec: ChartSpec, row: Row): string {
  if (spec.mark === 'point') {
    const idField = Object.keys(row).find(
      (k) => k !== spec.x.field && k !== spec.y.field && k !== spec.color?.field && typeof row[k] === 'string',
    );
    return idField ? String(row[idField]) : `(${row[spec.x.field]}, ${row[spec.y.field]})`;
  }
  const xl = spec.x.type === 'nominal' ? String(row[spec.x.field]) : `${spec.x.title ?? spec.x.field} ${row[spec.x.field]}`;
  return spec.color ? `${row[spec.color.field]}, ${xl}` : xl;
}
