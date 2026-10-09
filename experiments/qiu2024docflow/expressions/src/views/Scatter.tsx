import * as d3 from 'd3';
import { useMemo, useRef, useState } from 'react';
import { pointsInPolygon } from '../tools/select';
import { docText } from '../tools/csv';
import type { Corpus } from '../types';

const W = 520;
const H = 420;
const PAD = 16;

/** scatterplot_1 with lasso_1: draw a free-form lasso to select documents. */
export function Scatter({
  corpus,
  layout,
  selected,
  colorBy,
  onSelect,
}: {
  corpus: Corpus;
  layout: [number, number][];
  selected: number[];
  colorBy: string;
  onSelect: (rows: number[]) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [lasso, setLasso] = useState<[number, number][] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const pts = useMemo(
    () => layout.map(([x, y]) => [PAD + x * (W - 2 * PAD), PAD + y * (H - 2 * PAD)] as [number, number]),
    [layout],
  );
  const color = useMemo(() => {
    if (!colorBy) return () => '#16a34a';
    const values = [...new Set(corpus.rows.map((r) => r[colorBy]))];
    const scale = d3.scaleOrdinal<string, string>(d3.schemeTableau10).domain(values);
    return (row: number) => scale(corpus.rows[row][colorBy]);
  }, [corpus, colorBy]);
  const legend = colorBy ? [...new Set(corpus.rows.map((r) => r[colorBy]))].slice(0, 12) : [];
  const sel = new Set(selected);

  const local = (e: React.PointerEvent): [number, number] => {
    const rect = svg.current!.getBoundingClientRect();
    return [((e.clientX - rect.left) / rect.width) * W, ((e.clientY - rect.top) / rect.height) * H];
  };

  return (
    <div className="scatter-wrap">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="chart scatter"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          (e.target as Element).setPointerCapture?.(e.pointerId);
          setLasso([local(e)]);
        }}
        onPointerMove={(e) => {
          if (lasso) setLasso([...lasso, local(e)]);
        }}
        onPointerUp={() => {
          if (lasso && lasso.length > 2) onSelect(pointsInPolygon(pts, lasso));
          else onSelect([]);
          setLasso(null);
        }}
      >
        <rect x={0} y={0} width={W} height={H} fill="#fafafa" />
        {pts.map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={sel.has(i) ? 6 : 4.5}
            fill={color(i)}
            opacity={selected.length && !sel.has(i) ? 0.25 : 0.85}
            stroke={sel.has(i) ? '#111' : 'white'}
            strokeWidth={sel.has(i) ? 1.5 : 0.8}
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover(null)}
          />
        ))}
        {lasso && <path d={`M${lasso.map((p) => p.join(',')).join('L')}Z`} fill="rgba(37,99,235,.12)" stroke="#2563eb" strokeDasharray="4 3" />}
      </svg>
      {hover !== null && <div className="hover-doc">{docText(corpus, hover).slice(0, 220)}</div>}
      {legend.length > 0 && (
        <div className="legend">
          {legend.map((v) => (
            <span key={v}>
              <i style={{ background: color(corpus.rows.findIndex((r) => r[colorBy] === v)) }} />
              {v}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
