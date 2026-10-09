// Renders charts_1 / revised_charts_1 / custom_charts_1 (ChartSpec) as SVG.
import type React from 'react';
import type { ChartSpec } from '../../shared/types.ts';

const W = 300;
const H = 170;
const M = { l: 34, r: 10, t: 24, b: 30 };

export function ChartView({ spec, compact = false }: { spec: ChartSpec; compact?: boolean }) {
  const iw = W - M.l - M.r;
  const ih = H - M.t - M.b;
  const all = spec.series.flatMap((s) => s.points.map((p) => p.y));
  const max = Math.max(1, ...all);

  let body: React.ReactElement;
  if (spec.kind === 'number') {
    const pts = spec.series[0]?.points ?? [];
    body = (
      <g>
        {pts.slice(0, 3).map((p, i) => (
          <g key={i} transform={`translate(${W / 2 + (i - (Math.min(3, pts.length) - 1) / 2) * 100}, ${H / 2 + 6})`}>
            <text textAnchor="middle" fontSize={44} fontWeight={700} fill={spec.highlight === p.x ? '#e4572e' : spec.series[0].color}>{p.y}</text>
            <text textAnchor="middle" y={26} fontSize={11} fill="#cbd5e1">{String(p.x)}</text>
          </g>
        ))}
        <text x={W / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="#94a3b8">{spec.yLabel}</text>
      </g>
    );
  } else if (spec.kind === 'pie') {
    const pts = spec.series[0]?.points ?? [];
    const total = pts.reduce((a, p) => a + p.y, 0) || 1;
    const colors = ['#2563eb', '#e4572e', '#17a589', '#f2a541', '#8e5ad6', '#6b7280'];
    let a0 = -Math.PI / 2;
    const cx = 80, cy = H / 2 + 8, r = 58;
    body = (
      <g>
        {pts.map((p, i) => {
          const a1 = a0 + (p.y / total) * Math.PI * 2;
          const large = a1 - a0 > Math.PI ? 1 : 0;
          const d = pts.length === 1 ? `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0`
            : `M ${cx} ${cy} L ${cx + r * Math.cos(a0)} ${cy + r * Math.sin(a0)} A ${r} ${r} 0 ${large} 1 ${cx + r * Math.cos(a1)} ${cy + r * Math.sin(a1)} Z`;
          a0 = a1;
          const col = spec.highlight === p.x ? '#e4572e' : i === 0 ? spec.series[0].color : colors[i % colors.length];
          return <path key={i} d={d} fill={col} stroke="#0f172a" strokeWidth={1} />;
        })}
        {pts.map((p, i) => (
          <text key={i} x={155} y={M.t + 10 + i * 15} fontSize={11} fill="#e2e8f0">
            <tspan fill={spec.highlight === p.x ? '#e4572e' : i === 0 ? spec.series[0].color : colors[i % colors.length]}>■ </tspan>
            {String(p.x)}{spec.showLabels ? ` ${p.y} (${Math.round((p.y / total) * 100)}%)` : ''}
          </text>
        ))}
      </g>
    );
  } else if (spec.kind === 'bar') {
    const pts = spec.series[0]?.points ?? [];
    const bw = iw / Math.max(1, pts.length);
    body = (
      <g transform={`translate(${M.l},${M.t})`}>
        <line x1={0} x2={iw} y1={ih} y2={ih} stroke="#475569" />
        {pts.map((p, i) => {
          const h = (p.y / max) * ih;
          return (
            <g key={i} transform={`translate(${i * bw},0)`}>
              <rect x={bw * 0.15} width={bw * 0.7} y={ih - h} height={h} rx={2} fill={spec.highlight === p.x ? '#e4572e' : spec.series[0].color} />
              {spec.showLabels && <text x={bw / 2} y={ih - h - 4} textAnchor="middle" fontSize={11} fill="#e2e8f0">{p.y}</text>}
              <text x={bw / 2} y={ih + 13} textAnchor="middle" fontSize={10} fill="#cbd5e1">{shortName(String(p.x))}</text>
            </g>
          );
        })}
      </g>
    );
  } else {
    const n = Math.max(2, spec.series[0]?.points.length ?? 2);
    const x = (i: number) => (i / (n - 1)) * iw;
    const y = (v: number) => ih - (v / max) * ih;
    body = (
      <g transform={`translate(${M.l},${M.t})`}>
        <line x1={0} x2={iw} y1={ih} y2={ih} stroke="#475569" />
        <line x1={0} x2={0} y1={0} y2={ih} stroke="#475569" />
        <text x={-6} y={4} textAnchor="end" fontSize={10} fill="#94a3b8">{max}</text>
        <text x={-6} y={ih} textAnchor="end" fontSize={10} fill="#94a3b8">0</text>
        {spec.series.map((s) => {
          const col = spec.highlight === s.name ? '#e4572e' : s.color;
          const last = s.points[s.points.length - 1];
          return (
            <g key={s.name}>
              <polyline fill="none" stroke={col} strokeWidth={spec.highlight === s.name ? 3 : 2} points={s.points.map((p, i) => `${x(i)},${y(p.y)}`).join(' ')} />
              {last && spec.showLabels && <text x={x(s.points.length - 1)} y={y(last.y) - 5} textAnchor="end" fontSize={11} fill={col}>{shortName(s.name)} {last.y}</text>}
            </g>
          );
        })}
        <text x={0} y={ih + 14} fontSize={10} fill="#94a3b8">{String(spec.series[0]?.points[0]?.x ?? '')}</text>
        <text x={iw} y={ih + 14} textAnchor="end" fontSize={10} fill="#94a3b8">{String(spec.series[0]?.points.at(-1)?.x ?? '')}</text>
      </g>
    );
  }

  return (
    <svg className={`chart ${compact ? 'compact' : ''}`} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={spec.title}>
      <text x={8} y={15} fontSize={12} fontWeight={600} fill="#f8fafc">{spec.title}</text>
      {body}
    </svg>
  );
}

const shortName = (s: string) => (s.includes(' ') ? s.split(' ').slice(-1)[0] : s);
