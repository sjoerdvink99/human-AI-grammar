/**
 * [tool translate] evaluated records → charts (r24, r28, r37, r43, r48, r56, r50, r69).
 * Horizontal layout: one row per group (labels can be long prompts), value along x.
 */
import type { EvaluatedRecord } from '../types';
import { groupKey, stats } from '../engine/group';

export const PALETTE = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#edc948', '#b07aa1', '#ff9da7', '#9c755f', '#bab0ac'];

export interface ChartProps {
  records: EvaluatedRecord[];
  groupBy: string;
  chart?: 'bar' | 'strip' | 'histogram';
  colorBy?: string;
  width?: number;
  onGroupClick?: (group: string) => void;
  onPointClick?: (r: EvaluatedRecord) => void;
  highlight?: string; // record id
}

const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

export function EvalChart({ records, groupBy, chart = 'bar', colorBy = '', width = 300, onGroupClick, onPointClick, highlight }: ChartProps) {
  if (!records.length) return <div className="empty">No results yet.</div>;
  const categorical = records.every((r) => r.eval.kind === 'categorical');
  const gs = stats(records, groupBy);
  const labelW = Math.min(110, Math.max(40, width * 0.32));
  const plotW = width - labelW - 16;
  const rowH = chart === 'strip' ? 26 : 20;

  const colorKeys = colorBy ? [...new Set(records.map((r) => groupKey(r, colorBy)))] : [];
  const colorOf = (r: EvaluatedRecord) => (colorBy ? PALETTE[colorKeys.indexOf(groupKey(r, colorBy)) % PALETTE.length] : PALETTE[0]);
  const legend =
    colorBy && colorKeys.length > 1 ? (
      <div className="legend">
        {colorKeys.map((k, i) => (
          <span key={k}>
            <i style={{ background: PALETTE[i % PALETTE.length] }} />
            {trunc(k, 24)}
          </span>
        ))}
      </div>
    ) : null;

  if (categorical) {
    const h = gs.length * rowH + 22;
    return (
      <div>
        <svg width={width} height={h} className="chart">
          {gs.map((g, i) => {
            const y = i * rowH + 2;
            const rate = g.passRate ?? 0;
            return (
              <g key={g.key} className={onGroupClick ? 'clickable' : ''} onClick={() => onGroupClick?.(g.key)}>
                <title>{`${g.key}: ${Math.round(rate * 100)}% pass (${g.records.filter((r) => r.eval.value === 'pass').length}/${g.records.length})`}</title>
                <text x={labelW - 4} y={y + rowH / 2 + 4} textAnchor="end" className="axis-label">
                  {trunc(g.key, 16)}
                </text>
                <rect x={labelW} y={y + 2} width={plotW} height={rowH - 6} className="track" />
                <rect x={labelW} y={y + 2} width={plotW * rate} height={rowH - 6} fill="#59a14f" rx={2} />
                <text x={labelW + 4} y={y + rowH / 2 + 4} className="bar-value">
                  {Math.round(rate * 100)}%
                </text>
              </g>
            );
          })}
          <text x={labelW} y={h - 4} className="axis-label">
            pass rate
          </text>
        </svg>
      </div>
    );
  }

  const all = gs.flatMap((g) => g.values);
  if (!all.length) return <div className="empty">No numeric values.</div>;
  let lo = Math.min(0, ...all);
  let hi = Math.max(...all);
  if (hi === lo) hi = lo + 1;
  const x = (v: number) => labelW + ((v - lo) / (hi - lo)) * plotW;
  const axis = (h: number) => (
    <g>
      <line x1={labelW} x2={labelW + plotW} y1={h - 16} y2={h - 16} className="axis" />
      <text x={labelW} y={h - 3} className="axis-label">
        {fmt(lo)}
      </text>
      <text x={labelW + plotW} y={h - 3} textAnchor="end" className="axis-label">
        {fmt(hi)}
      </text>
    </g>
  );

  if (chart === 'histogram') {
    const bins = 10;
    const counts: { key: string; n: number }[][] = Array.from({ length: bins }, () => []);
    const recs = records.filter((r) => typeof r.eval.value === 'number');
    for (const r of recs) {
      const b = Math.min(bins - 1, Math.floor((((r.eval.value as number) - lo) / (hi - lo)) * bins));
      const k = colorBy ? groupKey(r, colorBy) : 'all';
      const e = counts[b].find((c) => c.key === k);
      if (e) e.n++;
      else counts[b].push({ key: k, n: 1 });
    }
    const maxN = Math.max(...counts.map((c) => c.reduce((a, b) => a + b.n, 0)));
    const H = 120;
    const bw = plotW / bins;
    return (
      <div>
        <svg width={width} height={H + 20} className="chart">
          {counts.map((c, i) => {
            let acc = 0;
            return c.map((s) => {
              const hh = (s.n / maxN) * (H - 10);
              acc += hh;
              const color = colorBy ? PALETTE[colorKeys.indexOf(s.key) % PALETTE.length] : PALETTE[0];
              return (
                <rect key={i + s.key} x={labelW + i * bw + 1} y={H - acc} width={bw - 2} height={hh} fill={color}>
                  <title>{`${s.key}: ${s.n}`}</title>
                </rect>
              );
            });
          })}
          <text x={labelW - 4} y={14} textAnchor="end" className="axis-label">
            n={maxN}
          </text>
          {axis(H + 20)}
        </svg>
        {legend}
      </div>
    );
  }

  const h = gs.length * rowH + 22;
  return (
    <div>
      <svg width={width} height={h} className="chart">
        {gs.map((g, i) => {
          const y = i * rowH + 2;
          const cy = y + rowH / 2;
          return (
            <g key={g.key}>
              <g className={onGroupClick ? 'clickable' : ''} onClick={() => onGroupClick?.(g.key)}>
                <title>{`${g.key}: mean ${g.mean === null ? '–' : fmt(g.mean)} (n=${g.values.length})`}</title>
                <text x={labelW - 4} y={cy + 4} textAnchor="end" className="axis-label">
                  {trunc(g.key, 16)}
                </text>
                {chart === 'bar' && g.mean !== null && (
                  <rect x={x(Math.max(lo, 0))} y={y + 3} width={Math.max(1, x(g.mean) - x(Math.max(lo, 0)))} height={rowH - 6} fill={PALETTE[0]} opacity={0.35} rx={2} />
                )}
                {g.mean !== null && <line x1={x(g.mean)} x2={x(g.mean)} y1={y + 2} y2={y + rowH - 2} stroke="#333" strokeWidth={2} />}
              </g>
              {g.records
                .filter((r) => typeof r.eval.value === 'number')
                .map((r, j) => (
                  <circle
                    key={r.id}
                    cx={x(r.eval.value as number)}
                    cy={chart === 'strip' ? cy + (((j * 7) % 11) - 5) : cy}
                    r={r.id === highlight ? 5 : 3}
                    fill={colorOf(r)}
                    stroke={r.id === highlight ? '#000' : 'white'}
                    strokeWidth={r.id === highlight ? 1.5 : 0.5}
                    className={onPointClick ? 'clickable' : ''}
                    onClick={(e) => {
                      e.stopPropagation();
                      onPointClick?.(r);
                    }}
                  >
                    <title>{`${fmt(r.eval.value as number)} — ${trunc(r.response, 120)}`}</title>
                  </circle>
                ))}
            </g>
          );
        })}
        {axis(h)}
      </svg>
      {legend}
    </div>
  );
}

export const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

/** one-line summary of a run, used in run history lists */
export function runSummary(records: EvaluatedRecord[]): string {
  const cat = records.filter((r) => r.eval.value === 'pass' || r.eval.value === 'fail');
  if (cat.length) return `${Math.round((100 * cat.filter((r) => r.eval.value === 'pass').length) / cat.length)}% pass (n=${cat.length})`;
  const nums = records.map((r) => r.eval.value).filter((v): v is number => typeof v === 'number');
  return nums.length ? `mean ${fmt(nums.reduce((a, b) => a + b, 0) / nums.length)} (n=${nums.length})` : 'no values';
}
