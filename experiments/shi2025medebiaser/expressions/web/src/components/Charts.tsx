// Small SVG charts: co-occurrence matrix (cooccurrence_view_1), loss curves, probability bars.
import type { CooccurrenceView, EpochLog } from '../../../shared/types.ts';

export function CooccurrenceMatrix({ view }: { view: CooccurrenceView }) {
  const n = view.labels.length;
  const cell = Math.max(28, Math.min(56, 320 / n));
  const left = 90;
  const top = 90;
  const w = left + n * cell + 10;
  const h = top + n * cell + 10;
  return (
    <svg width={w} height={h} className="chart" role="img" aria-label="Label co-occurrence matrix">
      {view.labels.map((l, i) => (
        <g key={l}>
          <text x={left - 6} y={top + i * cell + cell / 2 + 4} textAnchor="end" className="axis">{l}</text>
          <text transform={`translate(${left + i * cell + cell / 2 + 4},${top - 6}) rotate(-50)`} className="axis">{l}</text>
        </g>
      ))}
      {view.cells.map((c) => {
        const diag = c.row === c.col;
        return (
          <g key={`${c.row}-${c.col}`}>
            <rect
              x={left + c.col * cell}
              y={top + c.row * cell}
              width={cell - 2}
              height={cell - 2}
              rx={3}
              fill={diag ? `rgba(100,116,139,${0.15 + 0.6 * c.intensity})` : `rgba(37,99,235,${0.06 + 0.85 * c.intensity})`}
            >
              <title>
                {diag
                  ? `${view.labels[c.row]}: ${c.count} images`
                  : `${view.labels[c.row]} & ${view.labels[c.col]}: ${c.count} images — P(${view.labels[c.col]} | ${view.labels[c.row]}) = ${(c.conditional * 100).toFixed(0)}%`}
              </title>
            </rect>
            <text x={left + c.col * cell + (cell - 2) / 2} y={top + c.row * cell + cell / 2 + 3} textAnchor="middle" className={c.intensity > 0.55 ? 'cell-text light' : 'cell-text'}>
              {c.count}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function LabelBars({ view }: { view: CooccurrenceView }) {
  return (
    <div className="bars">
      {view.bars.map((b) => (
        <div key={b.label} className="bar-row">
          <span className="bar-label">{b.label}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${b.width * 100}%` }} /></span>
          <span className="bar-value">{b.count}</span>
        </div>
      ))}
    </div>
  );
}

export function LossChart({ history, width = 420, height = 160 }: { history: EpochLog[]; width?: number; height?: number }) {
  if (!history.length) return <div className="muted">No epochs yet</div>;
  const pad = { l: 36, r: 10, t: 10, b: 22 };
  const maxE = Math.max(...history.map((h) => h.epoch));
  const maxL = Math.max(...history.flatMap((h) => [h.trainLoss, h.valLoss, h.attentionLoss])) * 1.05;
  const x = (e: number) => pad.l + ((e - 1) / Math.max(1, maxE - 1)) * (width - pad.l - pad.r);
  const y = (v: number) => pad.t + (1 - v / maxL) * (height - pad.t - pad.b);
  const line = (k: keyof EpochLog) => history.map((h, i) => `${i ? 'L' : 'M'}${x(h.epoch)},${y(h[k] as number)}`).join(' ');
  const hasAtt = history.some((h) => h.attentionLoss > 0);
  return (
    <svg width={width} height={height} className="chart" role="img" aria-label="Loss curves">
      <line x1={pad.l} x2={width - pad.r} y1={height - pad.b} y2={height - pad.b} className="gridline" />
      {[0, 0.5, 1].map((f) => (
        <text key={f} x={pad.l - 4} y={y(maxL * f) + 3} textAnchor="end" className="axis">{(maxL * f).toFixed(2)}</text>
      ))}
      <text x={width - pad.r} y={height - 6} textAnchor="end" className="axis">epoch {maxE}</text>
      <path d={line('trainLoss')} className="series s1" />
      <path d={line('valLoss')} className="series s2" />
      {hasAtt && <path d={line('attentionLoss')} className="series s3" />}
      <g transform={`translate(${pad.l + 8},${pad.t + 8})`} className="legend">
        <text className="s1t">train</text>
        <text x={44} className="s2t">validation</text>
        {hasAtt && <text x={116} className="s3t">attention</text>}
      </g>
    </svg>
  );
}

export function ProbBar({ p, truth, threshold }: { p: number; truth: number; threshold: number }) {
  const wrong = (p >= threshold ? 1 : 0) !== truth;
  return (
    <span className={`prob ${wrong ? 'wrong' : ''}`} title={`${(p * 100).toFixed(1)}% — truth ${truth ? 'present' : 'absent'}`}>
      <span className="prob-fill" style={{ width: `${p * 100}%` }} />
      <span className="prob-thr" style={{ left: `${threshold * 100}%` }} />
    </span>
  );
}

export const pct = (v: number | null | undefined) => (v === null || v === undefined || Number.isNaN(v) ? '–' : `${(v * 100).toFixed(1)}`);
