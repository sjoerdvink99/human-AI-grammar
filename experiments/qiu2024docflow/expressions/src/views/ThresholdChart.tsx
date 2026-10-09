import * as d3 from 'd3';
import { useRef } from 'react';

const W = 420;
const H = 170;
const M = { l: 32, r: 10, t: 10, b: 28 };

/** threshold_chart_1: histogram of relevance_scores with a draggable retrieval_threshold line. */
export function ThresholdChart({
  scores,
  threshold,
  onChange,
}: {
  scores: number[];
  threshold: number;
  onChange: (t: number) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const x = d3.scaleLinear().domain([0, 1]).range([M.l, W - M.r]);
  const bins = d3.bin().domain([0, 1]).thresholds(20)(scores);
  const y = d3
    .scaleLinear()
    .domain([0, d3.max(bins, (b) => b.length) || 1])
    .nice()
    .range([H - M.b, M.t]);

  const setFromEvent = (e: React.PointerEvent) => {
    const rect = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    onChange(Math.round(Math.max(0, Math.min(1, x.invert(px))) * 100) / 100);
  };

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${H}`}
      className="chart"
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        setFromEvent(e);
      }}
      onPointerMove={(e) => e.buttons === 1 && setFromEvent(e)}
      style={{ cursor: 'ew-resize', touchAction: 'none' }}
    >
      {bins.map((b, i) => (
        <rect
          key={i}
          x={x(b.x0!) + 1}
          width={Math.max(0, x(b.x1!) - x(b.x0!) - 2)}
          y={y(b.length)}
          height={y(0) - y(b.length)}
          fill={b.x0! >= threshold ? '#0891b2' : '#cbd5e1'}
          rx={2}
        />
      ))}
      <line x1={M.l} x2={W - M.r} y1={y(0)} y2={y(0)} stroke="#94a3b8" />
      {x.ticks(5).map((t) => (
        <text key={t} x={x(t)} y={H - 10} textAnchor="middle" className="tick">
          {t}
        </text>
      ))}
      {y.ticks(4).map((t) => (
        <text key={t} x={M.l - 6} y={y(t) + 3} textAnchor="end" className="tick">
          {t}
        </text>
      ))}
      <text x={W - M.r} y={H - 0} textAnchor="end" className="tick">
        relevance score
      </text>
      <line x1={x(threshold)} x2={x(threshold)} y1={M.t - 4} y2={y(0)} stroke="#dc2626" strokeWidth={2} />
      <text x={x(threshold) + 4} y={M.t + 6} className="tick" fill="#dc2626">
        ≥ {threshold.toFixed(2)}
      </text>
    </svg>
  );
}
