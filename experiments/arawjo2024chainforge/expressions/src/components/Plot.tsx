import { quartiles, type PlotRow } from '../engine/plot';

export const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#b07aa1', '#edc948', '#9c755f', '#ff9da7', '#bab0ac'];

const ROW_H = 26;
const LABEL_W = 130;
const PLOT_W = 230;

function truncate(s: string, n: number) {
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

/**
 * Plot of evaluation results: pass-rate bars for categorical scores, box plots with points for
 * numeric scores. Rows are clickable (process 13: pick a configuration).
 */
export function Plot({
  rows,
  domain,
  selectedKey,
  onSelect,
  title,
}: {
  rows: PlotRow[];
  domain?: [number, number];
  selectedKey?: string;
  onSelect?: (row: PlotRow) => void;
  title?: string;
}) {
  if (rows.length === 0) return <div className="muted small">No evaluated responses to plot.</div>;
  const kind = rows[0].kind;
  const all = rows.flatMap((r) => r.values);
  let [lo, hi] = kind === 'categorical' ? [0, 1] : domain ?? [Math.min(...all), Math.max(...all)];
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
  const span = hi - lo || 1;
  const x = (v: number) => LABEL_W + ((v - lo) / span) * PLOT_W;
  const subs = [...new Set(rows.map((r) => r.sub))];
  const colorOf = (r: PlotRow, i: number) => PALETTE[(subs.length > 1 ? subs.indexOf(r.sub) : i) % PALETTE.length];
  const height = rows.length * ROW_H + 30;

  return (
    <div className="plot">
      {title && <div className="plot-title">{title}</div>}
      <svg width={LABEL_W + PLOT_W + 60} height={height} role="img">
        {rows.map((r, i) => {
          const y = i * ROW_H + 4;
          const color = colorOf(r, i);
          const selected = r.key === selectedKey;
          const label = r.sub ? `${r.group} · ${r.sub}` : r.group;
          return (
            <g key={r.key} className="plot-row" onClick={() => onSelect?.(r)} style={{ cursor: onSelect ? 'pointer' : 'default' }}>
              <rect x={0} y={y - 2} width={LABEL_W + PLOT_W + 60} height={ROW_H} fill={selected ? '#fff3c4' : 'transparent'} />
              <text x={LABEL_W - 6} y={y + ROW_H / 2} textAnchor="end" dominantBaseline="middle" className="plot-label">
                <title>{label}</title>
                {truncate(label, 20)}
              </text>
              {kind === 'categorical' ? (
                <CategoricalBar r={r} y={y} color={color} x={x} />
              ) : (
                <NumericBox r={r} y={y} color={color} x={x} />
              )}
            </g>
          );
        })}
        <line x1={LABEL_W} x2={LABEL_W + PLOT_W} y1={height - 24} y2={height - 24} stroke="#999" />
        {[0, 0.5, 1].map((t) => {
          const v = lo + t * span;
          return (
            <text key={t} x={x(v)} y={height - 10} textAnchor="middle" className="plot-axis">
              {kind === 'categorical' ? `${Math.round(v * 100)}%` : Number.isInteger(v) ? v : v.toFixed(1)}
            </text>
          );
        })}
      </svg>
    </div>
  );
}

function CategoricalBar({ r, y, color, x }: { r: PlotRow; y: number; color: string; x: (v: number) => number }) {
  const pass = r.values.filter((v) => v === 1).length;
  const rate = r.values.length ? pass / r.values.length : 0;
  return (
    <>
      <rect x={x(0)} y={y + 3} width={x(1) - x(0)} height={ROW_H - 10} fill="#eee" />
      <rect x={x(0)} y={y + 3} width={x(rate) - x(0)} height={ROW_H - 10} fill={color}>
        <title>
          {pass}/{r.values.length} passed
        </title>
      </rect>
      <text x={x(1) + 4} y={y + ROW_H / 2} dominantBaseline="middle" className="plot-value">
        {Math.round(rate * 100)}% ({pass}/{r.values.length})
      </text>
    </>
  );
}

function NumericBox({ r, y, color, x }: { r: PlotRow; y: number; color: string; x: (v: number) => number }) {
  if (r.values.length === 0)
    return (
      <text x={x(0)} y={y + ROW_H / 2} dominantBaseline="middle" className="plot-value">
        no values
      </text>
    );
  const q = quartiles(r.values);
  const mid = y + ROW_H / 2 - 2;
  return (
    <>
      <line x1={x(q.min)} x2={x(q.max)} y1={mid} y2={mid} stroke={color} />
      <rect x={x(q.q1)} y={mid - 7} width={Math.max(1, x(q.q3) - x(q.q1))} height={14} fill={color} fillOpacity={0.3} stroke={color} />
      <line x1={x(q.median)} x2={x(q.median)} y1={mid - 7} y2={mid + 7} stroke={color} strokeWidth={2} />
      {r.values.map((v, i) => (
        <circle key={i} cx={x(v)} cy={mid + ((i * 7) % 9) - 4} r={2} fill={color} fillOpacity={0.7} />
      ))}
      <text x={x(q.max) + 6} y={mid} dominantBaseline="middle" className="plot-value">
        <title>
          n={r.values.length} min={q.min} median={q.median} max={q.max}
        </title>
        μ {q.mean.toFixed(2)}
      </text>
    </>
  );
}
