import type { ReactNode } from 'react';

// Validated palette: A = blue, B = orange (categorical slots 1–2), tie = neutral gray.
export const COLORS = {
  A: '#257de0',
  B: '#f47230',
  tie: '#c4c4c4',
  consistent: '#257de0',
  inconsistent: '#c4c4c4',
  agree: '#0aac23',
  partial: '#fbb315',
  disagree: '#dc3c3d',
} as const;

export interface Segment {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface BarRow {
  key: string;
  label: ReactNode;
  segments: Segment[];
  extra?: ReactNode;
}

/**
 * Horizontal 100%-stacked bars, one per criterion. Segments are clickable when
 * `onSelect` is given (used to filter samples by category).
 */
export function StackedBars({
  rows,
  onSelect,
  selected,
  legend,
}: {
  rows: BarRow[];
  onSelect?: (rowKey: string, segmentKey: string) => void;
  selected?: { row: string; segment: string } | null;
  legend: { label: string; color: string }[];
}) {
  return (
    <div className="bars">
      <div className="legend">
        {legend.map((l) => (
          <span key={l.label}>
            <i style={{ background: l.color }} /> {l.label}
          </span>
        ))}
        {onSelect && <span className="muted">· click a segment to filter</span>}
      </div>
      {rows.map((row) => {
        const total = row.segments.reduce((s, x) => s + x.value, 0);
        return (
          <div className="bar-row" key={row.key}>
            <div className="bar-label">{row.label}</div>
            <div className="bar-track">
              {total === 0 && <span className="muted small">no data</span>}
              {row.segments
                .filter((s) => s.value > 0)
                .map((s) => {
                  const pct = (s.value / total) * 100;
                  const isSel = selected?.row === row.key && selected.segment === s.key;
                  return (
                    <button
                      key={s.key}
                      className={`bar-seg${isSel ? ' selected' : ''}${onSelect ? ' clickable' : ''}`}
                      style={{ width: `${pct}%`, background: s.color }}
                      title={`${s.label}: ${s.value} of ${total} (${pct.toFixed(0)}%)`}
                      onClick={onSelect ? () => onSelect(row.key, s.key) : undefined}
                      disabled={!onSelect}
                    >
                      {pct >= 9 ? s.value : ''}
                    </button>
                  );
                })}
            </div>
            {row.extra && <div className="bar-extra">{row.extra}</div>}
          </div>
        );
      })}
    </div>
  );
}

/** Two horizontal bars comparing scores (1–10) of output A and B. */
export function ScoreBars({ scoreA, scoreB }: { scoreA: number; scoreB: number }) {
  return (
    <div className="score-bars">
      {(
        [
          ['A', scoreA],
          ['B', scoreB],
        ] as const
      ).map(([k, v]) => (
        <div key={k} className="score-row">
          <span className={`pill pill-${k}`}>{k}</span>
          <div className="score-track">
            <div className="score-fill" style={{ width: `${(v / 10) * 100}%`, background: COLORS[k] }} />
          </div>
          <span className="score-val">{Number.isInteger(v) ? v : v.toFixed(1)}/10</span>
        </div>
      ))}
    </div>
  );
}

export const fmtPct = (x: number) => `${Math.round(x * 100)}%`;
export const fmtKappa = (k: number | null) => (k === null ? 'n/a' : k.toFixed(2));
