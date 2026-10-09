import { useState } from 'react';
import type { Colormap } from '../types';
import { Gradient } from './Gradient';

const W = 300, H = 150, L = 34, R = 8, T = 10, B = 22;

/** metric_charts item: a single-series line chart of a measure along the colormap (x = position 0..1). */
export function MetricChart({ title, unit, t, values, colormap, yMax, fmt = (v) => v.toFixed(1) }: {
  title: string;
  unit: string;
  t: number[];
  values: number[];
  colormap: Colormap;
  yMax?: number;
  fmt?: (v: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = yMax ?? niceMax(Math.max(...values));
  const x = (v: number) => L + v * (W - L - R);
  const y = (v: number) => T + (1 - v / max) * (H - T - B);
  const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(t[i]).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const ticks = [0, max / 2, max];
  return (
    <figure className="metric-chart">
      <figcaption>{title} <small>({unit})</small></figcaption>
      <div className="chart-box">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const px = ((e.clientX - r.left) / r.width) * W;
            const tt = Math.min(1, Math.max(0, (px - L) / (W - L - R)));
            setHover(Math.round(tt * (t.length - 1)));
          }}
          onPointerLeave={() => setHover(null)}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="grid" />
              <text x={L - 4} y={y(v) + 4} textAnchor="end" className="axis-label">{Math.round(v)}</text>
            </g>
          ))}
          <path d={path} className="series" />
          {hover !== null && (
            <g>
              <line x1={x(t[hover])} x2={x(t[hover])} y1={T} y2={H - B} className="crosshair" />
              <circle cx={x(t[hover])} cy={y(values[hover])} r={4} className="hover-dot" />
            </g>
          )}
          <foreignObject x={L} y={H - B + 6} width={W - L - R} height={12}>
            <Gradient colormap={colormap} height={10} />
          </foreignObject>
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: `${(x(t[hover]) / W) * 100}%` }}>
            t = {t[hover].toFixed(2)}<br /><b>{fmt(values[hover])}</b> {unit}
          </div>
        )}
      </div>
    </figure>
  );
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
