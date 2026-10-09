import { useState } from 'react';
import type { Analysis } from '../../../shared/types';

// Sequential blue ramp (light -> dark) for the month heatmap; single-series bar colour.
const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'];
const BAR = '#257de0';

/** pain_point_sheet / focused_sheet + pain_point_chart / focused_chart */
export default function AnalysisView({ analysis }: { analysis: Analysis }) {
  const [view, setView] = useState<'chart' | 'sheet'>('chart');
  return (
    <div className="analysis">
      <div className="row between">
        <h2>{analysis.kind === 'focused' ? 'Focused pain points' : 'Pain points'}</h2>
        <div className="row">
          <div className="segmented" role="tablist">
            <button className={view === 'chart' ? 'active' : ''} onClick={() => setView('chart')}>Chart</button>
            <button className={view === 'sheet' ? 'active' : ''} onClick={() => setView('sheet')}>Sheet</button>
          </div>
          <a className="button" href={`/api/reviews/analyses/${analysis.id}/sheet.csv`}>Download CSV</a>
        </div>
      </div>
      <p className="muted small">
        Counts are distinct reviews ({analysis.counts.totalReviews} total) that mention each pain point. A review can mention several.
      </p>
      {view === 'chart' ? <BarChart analysis={analysis} /> : <Sheet analysis={analysis} />}
      <h3>Details</h3>
      <div className="pp-grid">
        {analysis.counts.rows.map((r) => {
          const p = analysis.painPoints.find((x) => x.cluster === r.cluster)!;
          return (
            <div key={r.cluster} className="card pp">
              <div className="row between">
                <strong>{r.label}</strong>
                <span className="muted small">{r.total} reviews{r.avgRating !== null ? ` · ★ ${r.avgRating}` : ''}</span>
              </div>
              <p>{p.description}</p>
              <details>
                <summary className="small muted">Representative excerpts ({p.representativeQuotes.length})</summary>
                <ul className="quotes">{p.representativeQuotes.map((q, i) => <li key={i}>“{q}”</li>)}</ul>
              </details>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BarChart({ analysis }: { analysis: Analysis }) {
  const rows = analysis.counts.rows;
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.total));
  const labelW = 300;
  const barH = 22;
  const gap = 10;
  const plotW = 420;
  const h = rows.length * (barH + gap) + 30;
  const ticks = niceTicks(max);
  return (
    <figure className="chart">
      <figcaption>Reviews per pain point</figcaption>
      <svg width={labelW + plotW + 60} height={h} role="img" aria-label="Bar chart of reviews per pain point">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={labelW + (t / ticks[ticks.length - 1]) * plotW} x2={labelW + (t / ticks[ticks.length - 1]) * plotW} y1={0} y2={h - 24} stroke="#e6e6e6" />
            <text x={labelW + (t / ticks[ticks.length - 1]) * plotW} y={h - 8} fontSize={11} fill="#666" textAnchor="middle">{t}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y = i * (barH + gap);
          const w = Math.max(2, (r.total / ticks[ticks.length - 1]) * plotW);
          return (
            <g key={r.cluster} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={0} y={y - gap / 2} width={labelW + plotW + 60} height={barH + gap} fill={hover === i ? '#f3f6fa' : 'transparent'} />
              <text x={labelW - 10} y={y + barH / 2 + 4} fontSize={12} fill="#191919" textAnchor="end">
                {r.label.length > 44 ? r.label.slice(0, 43) + '…' : r.label}
                <title>{r.label}</title>
              </text>
              <path d={roundedBar(labelW, y, w, barH)} fill={BAR} />
              <text x={labelW + w + 6} y={y + barH / 2 + 4} fontSize={12} fill="#191919">{r.total}</text>
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <div className="tooltip">
          <strong>{rows[hover].label}</strong>
          <div>{rows[hover].total} reviews · avg rating {rows[hover].avgRating ?? '–'}</div>
          <div className="small muted">{analysis.counts.months.map((m, j) => `${m}: ${rows[hover].byMonth[j]}`).join(' · ')}</div>
        </div>
      )}
    </figure>
  );
}

/** Horizontal bar with 4px rounded data end, square at the baseline. */
function roundedBar(x: number, y: number, w: number, h: number) {
  const r = Math.min(4, w / 2);
  return `M${x},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h - r} Q${x + w},${y + h} ${x + w - r},${y + h} H${x} Z`;
}

function niceTicks(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((s) => max / s <= 6) ?? Math.ceil(max / 5);
  const top = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let t = 0; t <= top; t += step) out.push(t);
  return out;
}

function Sheet({ analysis }: { analysis: Analysis }) {
  const { months, rows } = analysis.counts;
  const max = Math.max(1, ...rows.flatMap((r) => r.byMonth));
  return (
    <div className="sheet-wrap">
      <table className="sheet heat">
        <thead>
          <tr>
            <th>Pain point</th>
            <th className="num">Total</th>
            <th className="num">Avg ★</th>
            {months.map((m) => <th key={m} className="num">{m}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.cluster}>
              <td>{r.label}</td>
              <td className="num"><strong>{r.total}</strong></td>
              <td className="num">{r.avgRating ?? '–'}</td>
              {r.byMonth.map((v, j) => {
                const step = v === 0 ? -1 : Math.min(RAMP.length - 1, Math.floor((v / max) * (RAMP.length - 1)));
                return (
                  <td key={j} className="num" title={`${r.label} — ${months[j]}: ${v}`} style={step >= 0 ? { background: RAMP[step], color: step >= 3 ? '#fff' : '#191919' } : undefined}>
                    {v}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="legend small muted">
        Cell shade = reviews that month: <span className="swatch" style={{ background: RAMP[0] }} /> few
        <span className="swatch" style={{ background: RAMP[RAMP.length - 1] }} /> many
      </div>
    </div>
  );
}
