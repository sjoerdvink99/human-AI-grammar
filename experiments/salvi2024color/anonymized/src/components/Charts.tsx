import { extent, frequencies, numericValues } from '../engine/stats';
import type { ColumnMetric, Table } from '../engine/types';

const SYN = '#3b6fd8';
const REF = '#e07b39';

/** r14 item — distribution of one column, synthetic vs reference. */
export function DistributionOverlay({ synth, reference: ref, metric }: { synth: Table; reference: Table; metric: ColumnMetric }) {
  const W = 260;
  const H = 130;
  const pad = { l: 6, r: 6, t: 6, b: 18 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  let bars: { label: string; a: number; b: number }[] = [];
  if (metric.type === 'numeric') {
    const a = numericValues(synth, metric.column);
    const b = numericValues(ref, metric.column);
    const [lo, hi] = extent([...a, ...b]);
    const bins = 16;
    const ca = new Array(bins).fill(0);
    const cb = new Array(bins).fill(0);
    const idx = (v: number) => Math.min(bins - 1, Math.floor(((v - lo) / (hi - lo)) * bins));
    a.forEach((v) => ca[idx(v)]++);
    b.forEach((v) => cb[idx(v)]++);
    bars = ca.map((_, i) => ({
      label: i === 0 ? String(Math.round(lo * 100) / 100) : i === bins - 1 ? String(Math.round(hi * 100) / 100) : '',
      a: ca[i] / (a.length || 1),
      b: cb[i] / (b.length || 1),
    }));
  } else {
    const fa = frequencies(synth, metric.column);
    const fb = frequencies(ref, metric.column);
    const na = synth.rows.length || 1;
    const nb = ref.rows.length || 1;
    const keys = [...new Set([...fa.keys(), ...fb.keys()])].slice(0, 12);
    bars = keys.map((k) => ({ label: k, a: (fa.get(k) ?? 0) / na, b: (fb.get(k) ?? 0) / nb }));
  }
  const max = Math.max(0.0001, ...bars.map((d) => Math.max(d.a, d.b)));
  const bw = iw / Math.max(1, bars.length);
  return (
    <figure className="chart-card">
      <figcaption>
        <strong>{metric.column}</strong>
        <span className="muted"> {metric.type === 'numeric' ? 'KS' : 'TVD'} {metric.distance.toFixed(3)}</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%">
        {bars.map((d, i) => (
          <g key={i}>
            <rect x={pad.l + i * bw + 1} y={pad.t + ih - (d.a / max) * ih} width={bw / 2 - 1} height={(d.a / max) * ih} fill={SYN} />
            <rect x={pad.l + i * bw + bw / 2} y={pad.t + ih - (d.b / max) * ih} width={bw / 2 - 1} height={(d.b / max) * ih} fill={REF} />
            {d.label && (
              <text x={pad.l + i * bw + bw / 2} y={H - 4} fontSize={9} textAnchor={metric.type === 'numeric' ? (i === 0 ? 'start' : 'end') : 'middle'} fill="#555">
                {d.label}
              </text>
            )}
          </g>
        ))}
        <line x1={pad.l} x2={W - pad.r} y1={pad.t + ih} y2={pad.t + ih} stroke="#bbb" />
      </svg>
      {metric.type === 'numeric' && (
        <div className="muted small">
          mean {metric.synthMean?.toFixed(2)} vs {metric.refMean?.toFixed(2)} · sd {metric.synthSd?.toFixed(2)} vs {metric.refSd?.toFixed(2)}
        </div>
      )}
    </figure>
  );
}

export function SeriesLegend() {
  return (
    <div className="legend">
      <span className="legend-item"><span className="swatch" style={{ background: SYN }} />synthetic</span>
      <span className="legend-item"><span className="swatch" style={{ background: REF }} />reference</span>
    </div>
  );
}

function divergingColor(v: number): string {
  // -1 → orange, 0 → white, 1 → blue
  const t = Math.max(-1, Math.min(1, v));
  const [r, g, b] = t >= 0 ? [59, 111, 216] : [224, 123, 57];
  const a = Math.abs(t);
  return `rgb(${Math.round(255 - (255 - r) * a)},${Math.round(255 - (255 - g) * a)},${Math.round(255 - (255 - b) * a)})`;
}

/** r15 item — a correlation matrix as a heatmap. */
export function Heatmap({ title, labels, matrix }: { title: string; labels: string[]; matrix: number[][] }) {
  const cell = 34;
  const left = 70;
  const top = 8;
  const W = left + labels.length * cell + 4;
  const H = top + labels.length * cell + 64;
  return (
    <figure className="chart-card">
      <figcaption><strong>{title}</strong></figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }}>
        {matrix.map((row, i) =>
          row.map((v, j) => (
            <g key={`${i}-${j}`}>
              <rect x={left + j * cell} y={top + i * cell} width={cell - 2} height={cell - 2} fill={divergingColor(v)} />
              <text x={left + j * cell + cell / 2 - 1} y={top + i * cell + cell / 2 + 3} fontSize={9} textAnchor="middle" fill={Math.abs(v) > 0.6 ? '#fff' : '#333'}>
                {v.toFixed(2)}
              </text>
            </g>
          )),
        )}
        {labels.map((l, i) => (
          <g key={l}>
            <text x={left - 4} y={top + i * cell + cell / 2 + 3} fontSize={10} textAnchor="end" fill="#444">{l}</text>
            <text transform={`translate(${left + i * cell + cell / 2} ${top + labels.length * cell + 6}) rotate(45)`} fontSize={10} fill="#444">{l}</text>
          </g>
        ))}
      </svg>
    </figure>
  );
}

/** r16 — per-column fidelity scores. */
export function ScoreBars({ metrics }: { metrics: ColumnMetric[] }) {
  const W = 420;
  const row = 22;
  const left = 90;
  const H = metrics.length * row + 22;
  const iw = W - left - 40;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ maxWidth: W }}>
      {metrics.map((m, i) => (
        <g key={m.column}>
          <text x={left - 6} y={i * row + 15} fontSize={11} textAnchor="end" fill="#333">{m.column}</text>
          <rect x={left} y={i * row + 4} width={iw} height={row - 8} fill="#eef1f5" />
          <rect x={left} y={i * row + 4} width={Math.max(0, m.score) * iw} height={row - 8} fill={m.score > 0.85 ? '#2f9e74' : m.score > 0.7 ? '#b5a22c' : '#c0504a'} />
          <text x={left + iw + 4} y={i * row + 15} fontSize={11} fill="#333">{m.score.toFixed(2)}</text>
        </g>
      ))}
      {[0, 0.5, 1].map((t) => (
        <text key={t} x={left + t * iw} y={H - 4} fontSize={9} textAnchor="middle" fill="#777">{t}</text>
      ))}
    </svg>
  );
}
