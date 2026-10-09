import * as d3 from 'd3';

/** Small line chart over iterations; clicking a point selects that iteration. */
export function LineChart({
  title,
  points,
  width = 162,
  height = 110,
  color = '#4e79a7',
  domain = [0, 1],
  format = (v: number) => `${Math.round(v * 100)}%`,
  selected,
  onSelect,
}: {
  title: string;
  points: { x: number; y: number }[];
  width?: number;
  height?: number;
  color?: string;
  domain?: [number, number];
  format?: (v: number) => string;
  selected?: number | null;
  onSelect?: (x: number) => void;
}) {
  const m = { l: 32, r: 8, t: 18, b: 18 };
  const xs = points.map((p) => p.x);
  const x = d3
    .scaleLinear()
    .domain(xs.length > 1 ? (d3.extent(xs) as [number, number]) : [(xs[0] ?? 1) - 1, (xs[0] ?? 1) + 1])
    .range([m.l, width - m.r]);
  const y = d3.scaleLinear().domain(domain).range([height - m.b, m.t]);
  const line = d3
    .line<{ x: number; y: number }>()
    .x((p) => x(p.x))
    .y((p) => y(p.y));
  const last = points.at(-1);
  return (
    <svg width={width} height={height} className="chart">
      <text x={m.l} y={11} className="chart-title">
        {title}
        {last ? ` — ${format(last.y)}` : ''}
      </text>
      {y.ticks(3).map((t) => (
        <g key={t}>
          <line x1={m.l} x2={width - m.r} y1={y(t)} y2={y(t)} className="grid" />
          <text x={m.l - 4} y={y(t) + 3} textAnchor="end" className="tick">
            {format(t)}
          </text>
        </g>
      ))}
      {points.map((p) => (
        <text key={'t' + p.x} x={x(p.x)} y={height - 4} textAnchor="middle" className="tick">
          {p.x}
        </text>
      ))}
      <path d={line(points) ?? ''} stroke={color} strokeWidth={2} fill="none" />
      {points.map((p) => (
        <circle
          key={p.x}
          cx={x(p.x)}
          cy={y(p.y)}
          r={selected === p.x ? 6 : 4}
          fill={selected === p.x ? '#111' : color}
          className="clickable"
          onClick={() => onSelect?.(p.x)}
        >
          <title>
            iteration {p.x}: {format(p.y)}
          </title>
        </circle>
      ))}
    </svg>
  );
}

/** Horizontal bar chart for distributions. */
export function Bars({
  data,
  width = 300,
  barH = 14,
  format = (v: number) => String(v),
  max,
}: {
  data: { key: string; value: number; color: string }[];
  width?: number;
  barH?: number;
  format?: (v: number) => string;
  max?: number;
}) {
  const lw = 100;
  const mx = max ?? Math.max(1e-9, ...data.map((d) => d.value));
  return (
    <svg width={width} height={data.length * (barH + 4) + 2} className="chart">
      {data.map((d, i) => (
        <g key={d.key} transform={`translate(0,${i * (barH + 4)})`}>
          <text x={lw - 6} y={barH - 3} textAnchor="end" className="tick">
            {d.key}
          </text>
          <rect x={lw} y={0} width={Math.max(1, ((width - lw - 40) * d.value) / mx)} height={barH} fill={d.color} rx={2} />
          <text x={lw + ((width - lw - 40) * d.value) / mx + 4} y={barH - 3} className="tick">
            {format(d.value)}
          </text>
        </g>
      ))}
    </svg>
  );
}
