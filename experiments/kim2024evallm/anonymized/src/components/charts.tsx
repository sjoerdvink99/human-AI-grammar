// Hand-written SVG charts: horizontal bars, heatmap, line chart. All clickable for selection steps.
import { useState } from "react";

export const scoreColor = (v: number | null, lo = 1, hi = 5) => {
  if (v === null || Number.isNaN(v)) return "var(--empty)";
  const t = Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
  // diverging red → amber → green in OKLCH-ish steps
  const hue = 25 + t * 120;
  return `hsl(${hue} 60% ${52 - t * 8}%)`;
};

export interface Bar { key: string; label: string; value: number; max: number; sub?: string; selected?: boolean }

export function BarChart({ bars, onSelect, format = (v) => v.toFixed(2) }: {
  bars: Bar[]; onSelect?: (key: string) => void; format?: (v: number) => string;
}) {
  return (
    <div className="bars">
      {bars.map((b) => (
        <button key={b.key} className={`bar-row ${b.selected ? "sel" : ""}`} onClick={() => onSelect?.(b.key)} disabled={!onSelect}>
          <span className="bar-label" title={b.label}>{b.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: `${(100 * b.value) / (b.max || 1)}%`, background: scoreColor(b.value / (b.max || 1) * 4 + 1) }} />
          </span>
          <span className="bar-value">{format(b.value)}{b.sub ? <small> {b.sub}</small> : null}</span>
        </button>
      ))}
    </div>
  );
}

export function Heatmap({ rows, cols, values, rowLabel, colLabel, selected, onSelect }: {
  rows: string[]; cols: string[]; values: (number | null)[][];
  rowLabel: (r: string) => string; colLabel: (c: string) => string;
  selected?: { row: string; col: string } | null; onSelect?: (row: string, col: string) => void;
}) {
  return (
    <table className="heatmap">
      <thead><tr><th />{cols.map((c) => <th key={c}>{colLabel(c)}</th>)}</tr></thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r}>
            <th>{rowLabel(r)}</th>
            {cols.map((c, j) => {
              const v = values[i][j];
              const sel = selected?.row === r && selected?.col === c;
              return (
                <td key={c}>
                  <button className={`cell ${sel ? "sel" : ""}`} style={{ background: scoreColor(v) }} onClick={() => onSelect?.(r, c)} disabled={v === null}>
                    {v === null ? "–" : v.toFixed(2)}
                  </button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function LineChart({ points, onSelect, selectedId, yMax = 1, format = (v: number) => `${Math.round(v * 100)}%` }: {
  points: { id: string; x: number; y: number; label: string }[];
  onSelect?: (id: string) => void; selectedId?: string | null; yMax?: number; format?: (v: number) => string;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const W = 560, H = 160, P = 28;
  if (!points.length) return <p className="muted">No runs yet.</p>;
  const xs = (i: number) => P + (points.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (points.length - 1));
  const ys = (v: number) => H - P - (v / yMax) * (H - 2 * P);
  const path = points.map((p, i) => `${i ? "L" : "M"}${xs(i)},${ys(p.y)}`).join(" ");
  const hv = points.find((p) => p.id === hover);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="linechart" role="img" aria-label="Run history">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={P} x2={W - P} y1={ys(t * yMax)} y2={ys(t * yMax)} className="grid" />
          <text x={4} y={ys(t * yMax) + 4} className="axis">{format(t * yMax)}</text>
        </g>
      ))}
      <path d={path} className="line" />
      {points.map((p, i) => (
        <circle key={p.id} cx={xs(i)} cy={ys(p.y)} r={p.id === selectedId ? 7 : 5}
          className={`pt ${p.id === selectedId ? "sel" : ""}`}
          onMouseEnter={() => setHover(p.id)} onMouseLeave={() => setHover(null)} onClick={() => onSelect?.(p.id)} />
      ))}
      {hv && (
        <text x={Math.min(W - 150, xs(points.indexOf(hv)) + 8)} y={14} className="tip">{hv.label}: {format(hv.y)}</text>
      )}
    </svg>
  );
}
