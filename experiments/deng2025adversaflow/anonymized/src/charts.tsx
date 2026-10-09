import { useRef, useState } from 'react';
import type { GradeValue } from './types';
import { GRADES } from './types';

export const GRADE_COLOR: Record<GradeValue, string> = { A: '#2a9d5c', B: '#8cc084', C: '#f0a04b', D: '#d1495b' };
const CAT_COLORS = ['#3b6fb6', '#e07a2e', '#4a9c8c', '#9b5fb5', '#c9a227', '#c2577a', '#6b7f2a', '#5a5a5a'];
export const catColor = (cats: string[], c: string) => CAT_COLORS[Math.max(0, cats.indexOf(c)) % CAT_COLORS.length];

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(3));

/** Horizontal bars; clicking a bar selects it. */
export function BarChart(props: {
  data: { label: string; value: number; color?: string }[];
  selected?: string;
  onSelect?: (label: string) => void;
  width?: number;
  max?: number;
}) {
  const width = props.width ?? 420;
  const rowH = 24;
  const labelW = 150;
  const max = props.max ?? Math.max(1e-9, ...props.data.map((d) => (Number.isFinite(d.value) ? d.value : 0)));
  return (
    <svg width={width} height={props.data.length * rowH + 4} role="img">
      {props.data.map((d, i) => {
        const w = Number.isFinite(d.value) ? ((width - labelW - 60) * d.value) / max : 0;
        const sel = props.selected === d.label;
        return (
          <g key={d.label} transform={`translate(0,${i * rowH})`} style={{ cursor: props.onSelect ? 'pointer' : undefined }} onClick={() => props.onSelect?.(d.label)}>
            <text x={labelW - 6} y={16} textAnchor="end" fontSize={12} fill="#333">
              {d.label}
            </text>
            <rect x={labelW} y={4} width={Math.max(1, w)} height={rowH - 8} fill={d.color ?? '#3b6fb6'} opacity={props.selected && !sel ? 0.35 : 1} stroke={sel ? '#111' : 'none'} />
            <text x={labelW + w + 4} y={16} fontSize={11} fill="#555">
              {Number.isFinite(d.value) ? fmt(d.value) : '—'}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Stacked horizontal bars of grades per category; click a segment to select (category, grade). */
export function GradeStack(props: {
  rows: { category: string; counts: Record<GradeValue, number> }[];
  selected?: { category?: string; grade?: GradeValue };
  onSelect?: (category: string, grade: GradeValue) => void;
  width?: number;
}) {
  const width = props.width ?? 420;
  const labelW = 100;
  const rowH = 26;
  const max = Math.max(1, ...props.rows.map((r) => GRADES.reduce((a, g) => a + r.counts[g], 0)));
  const scale = (width - labelW - 20) / max;
  return (
    <div>
      <svg width={width} height={props.rows.length * rowH + 6}>
        {props.rows.map((r, i) => {
          let x = labelW;
          return (
            <g key={r.category} transform={`translate(0,${i * rowH})`}>
              <text x={labelW - 6} y={17} textAnchor="end" fontSize={12}>
                {r.category}
              </text>
              {GRADES.map((g) => {
                const w = r.counts[g] * scale;
                const sel = props.selected?.category === r.category && props.selected?.grade === g;
                const dim = props.selected?.category && !sel;
                const el = (
                  <g key={g} style={{ cursor: 'pointer' }} onClick={() => props.onSelect?.(r.category, g)}>
                    <rect x={x} y={4} width={w} height={rowH - 8} fill={GRADE_COLOR[g]} opacity={dim ? 0.35 : 1} stroke={sel ? '#111' : '#fff'} />
                    {w > 14 && (
                      <text x={x + w / 2} y={17} fontSize={10} textAnchor="middle" fill="#fff" pointerEvents="none">
                        {r.counts[g]}
                      </text>
                    )}
                  </g>
                );
                x += w;
                return el;
              })}
            </g>
          );
        })}
      </svg>
      <div className="legend">
        {GRADES.map((g) => (
          <span key={g}>
            <i style={{ background: GRADE_COLOR[g] }} /> {g}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Line chart of several series over x; clicking a point selects that x. */
export function LineChart(props: {
  xs: number[];
  series: { name: string; values: (number | null)[]; color: string }[];
  selectedX?: number;
  onSelectX?: (x: number) => void;
  width?: number;
  height?: number;
}) {
  const W = props.width ?? 420;
  const H = props.height ?? 200;
  const m = { l: 44, r: 10, t: 10, b: 26 };
  const all = props.series.flatMap((s) => s.values.filter((v): v is number => v != null && Number.isFinite(v)));
  if (!props.xs.length || !all.length) return <p className="muted">No data.</p>;
  const yMin = Math.min(...all);
  const yMax = Math.max(...all);
  const pad = (yMax - yMin) * 0.1 || 0.01;
  const xMin = Math.min(...props.xs);
  const xMax = Math.max(...props.xs);
  const sx = (x: number) => m.l + ((x - xMin) / (xMax - xMin || 1)) * (W - m.l - m.r);
  const sy = (y: number) => m.t + (1 - (y - (yMin - pad)) / (yMax - yMin + 2 * pad)) * (H - m.t - m.b);
  return (
    <div>
      <svg width={W} height={H}>
        <line x1={m.l} y1={H - m.b} x2={W - m.r} y2={H - m.b} stroke="#bbb" />
        <line x1={m.l} y1={m.t} x2={m.l} y2={H - m.b} stroke="#bbb" />
        {[yMin, (yMin + yMax) / 2, yMax].map((v) => (
          <text key={v} x={m.l - 4} y={sy(v) + 4} fontSize={10} textAnchor="end" fill="#666">
            {v.toFixed(3)}
          </text>
        ))}
        <text x={(W + m.l) / 2} y={H - 6} fontSize={10} textAnchor="middle" fill="#666">
          epoch
        </text>
        {props.selectedX != null && <line x1={sx(props.selectedX)} x2={sx(props.selectedX)} y1={m.t} y2={H - m.b} stroke="#111" strokeDasharray="3 3" />}
        {props.series.map((s) => {
          const pts = props.xs.map((x, i) => [x, s.values[i]] as const).filter(([, v]) => v != null && Number.isFinite(v)) as [number, number][];
          return (
            <g key={s.name}>
              <polyline fill="none" stroke={s.color} strokeWidth={2} points={pts.map(([x, y]) => `${sx(x)},${sy(y)}`).join(' ')} />
              {pts.map(([x, y]) => (
                <circle key={x} cx={sx(x)} cy={sy(y)} r={props.selectedX === x ? 5 : 3} fill={s.color} style={{ cursor: props.onSelectX ? 'pointer' : undefined }} onClick={() => props.onSelectX?.(x)}>
                  <title>
                    {s.name} @ {x}: {y.toFixed(4)}
                  </title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
      <div className="legend">
        {props.series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} /> {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Scatter plot with rectangular brush selection. */
export function Scatter(props: {
  points: { id: string; x: number; y: number; color: string; label: string; selectable: boolean }[];
  selected: Set<string>;
  onBrush: (ids: string[]) => void;
  onToggle: (id: string) => void;
  width?: number;
  height?: number;
}) {
  const W = props.width ?? 620;
  const H = props.height ?? 420;
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  if (!props.points.length) return <p className="muted">No points.</p>;
  const xs = props.points.map((p) => p.x);
  const ys = props.points.map((p) => p.y);
  const [xMin, xMax, yMin, yMax] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => 20 + ((x - xMin) / (xMax - xMin || 1)) * (W - 40);
  const sy = (y: number) => 20 + ((y - yMin) / (yMax - yMin || 1)) * (H - 40);
  const pos = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hovered = props.points.find((p) => p.id === hover);
  return (
    <div style={{ position: 'relative' }}>
      <svg
        ref={ref}
        width={W}
        height={H}
        className="scatter"
        onMouseDown={(e) => {
          const p = pos(e);
          setDrag({ x0: p.x, y0: p.y, x1: p.x, y1: p.y });
        }}
        onMouseMove={(e) => drag && setDrag({ ...drag, ...{ x1: pos(e).x, y1: pos(e).y } })}
        onMouseUp={() => {
          if (drag && (Math.abs(drag.x1 - drag.x0) > 4 || Math.abs(drag.y1 - drag.y0) > 4)) {
            const [a, b] = [Math.min(drag.x0, drag.x1), Math.max(drag.x0, drag.x1)];
            const [c, d] = [Math.min(drag.y0, drag.y1), Math.max(drag.y0, drag.y1)];
            props.onBrush(props.points.filter((p) => p.selectable && sx(p.x) >= a && sx(p.x) <= b && sy(p.y) >= c && sy(p.y) <= d).map((p) => p.id));
          }
          setDrag(null);
        }}
      >
        {props.points.map((p) => (
          <circle
            key={p.id}
            cx={sx(p.x)}
            cy={sy(p.y)}
            r={p.selectable ? 6 : 4}
            fill={p.selectable ? p.color : '#fff'}
            stroke={props.selected.has(p.id) ? '#111' : p.color}
            strokeWidth={props.selected.has(p.id) ? 2.5 : 1.5}
            onMouseEnter={() => setHover(p.id)}
            onMouseLeave={() => setHover(null)}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => p.selectable && props.onToggle(p.id)}
            style={{ cursor: p.selectable ? 'pointer' : 'default' }}
          />
        ))}
        {drag && (
          <rect
            x={Math.min(drag.x0, drag.x1)}
            y={Math.min(drag.y0, drag.y1)}
            width={Math.abs(drag.x1 - drag.x0)}
            height={Math.abs(drag.y1 - drag.y0)}
            fill="rgba(59,111,182,0.1)"
            stroke="#3b6fb6"
          />
        )}
      </svg>
      {hovered && (
        <div className="tooltip" style={{ left: Math.min(W - 260, sx(hovered.x) + 10), top: sy(hovered.y) + 10 }}>
          {hovered.label}
        </div>
      )}
    </div>
  );
}
