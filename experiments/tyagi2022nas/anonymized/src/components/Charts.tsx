/** Small SVG charts: loop history (process 2) and score histograms (r8, r9). */
import { GenerationStats } from '../lib/process2';

export function HistoryChart({ history, width = 420, height = 190 }: { history: GenerationStats[]; width?: number; height?: number }) {
  if (history.length === 0) return null;
  const pad = 32;
  const fits = history.flatMap((h) => [h.bestFit, h.meanFit]);
  const lo = Math.min(...fits);
  const hi = Math.max(...fits);
  const gens = Math.max(1, history.length - 1);
  const x = (g: number) => pad + ((width - pad - 8) * g) / gens;
  const top = 40;
  const y = (v: number) => height - pad + 8 - ((height - pad + 8 - top) * (v - lo)) / (hi - lo || 1);
  const ya = (v: number) => height - pad + 8 - (height - pad + 8 - top) * v;
  const path = (f: (h: GenerationStats) => number, sy: (v: number) => number) => history.map((h, i) => `${i ? 'L' : 'M'}${x(i)},${sy(f(h))}`).join(' ');
  return (
    <svg width={width} height={height} className="chart">
      <line x1={pad} x2={width - 8} y1={height - pad + 8} y2={height - pad + 8} className="axis" />
      <line x1={pad} x2={pad} y1={top} y2={height - pad + 8} className="axis" />
      <path d={path((h) => h.bestFit, y)} className="series best" />
      <path d={path((h) => h.meanFit, y)} className="series mean" />
      <path d={path((h) => h.meanAgree, ya)} className="series agree" />
      <text x={pad} y={height - 6} className="tick">gen 0</text>
      <text x={width - 8} y={height - 6} textAnchor="end" className="tick">gen {history.length - 1}</text>
      <text x={pad - 4} y={top + 4} textAnchor="end" className="tick">{hi.toFixed(2)}</text>
      <text x={pad - 4} y={height - pad + 8} textAnchor="end" className="tick">{lo.toFixed(2)}</text>
      <g className="legend" transform={`translate(${pad},14)`}>
        <text className="best">— best fit (r8)</text>
        <text x={110} className="mean">— mean fit (r8)</text>
        <text x={220} className="agree">- - mean agreement (r9, 0–1)</text>
      </g>
    </svg>
  );
}

export function Histogram({ values, label, width = 220, height = 70, bins = 16, marker }: { values: number[]; label: string; width?: number; height?: number; bins?: number; marker?: number }) {
  if (values.length === 0) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const counts = Array(bins).fill(0);
  values.forEach((v) => counts[Math.min(bins - 1, Math.floor(((v - lo) / (hi - lo || 1)) * bins))]++);
  const max = Math.max(...counts);
  const bw = width / bins;
  return (
    <figure className="histogram">
      <svg width={width} height={height + 14}>
        {counts.map((c, i) => (
          <rect key={i} x={i * bw + 1} width={bw - 2} y={height - (height * c) / max} height={(height * c) / max} />
        ))}
        {marker !== undefined && <line className="marker" x1={((marker - lo) / (hi - lo || 1)) * width} x2={((marker - lo) / (hi - lo || 1)) * width} y1={0} y2={height} />}
        <text x={0} y={height + 12} className="tick">{lo.toFixed(2)}</text>
        <text x={width} y={height + 12} textAnchor="end" className="tick">{hi.toFixed(2)}</text>
      </svg>
      <figcaption>{label}</figcaption>
    </figure>
  );
}
