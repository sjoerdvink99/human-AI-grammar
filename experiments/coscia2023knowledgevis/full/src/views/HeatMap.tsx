import * as d3 from 'd3';
import type { PredictionRow, Prompt } from '../../shared/types';
import { promptShortName, type ClusterInfo } from '../lib/colors';

interface Props {
  prompts: Prompt[];
  predictions: PredictionRow[];
  info: ClusterInfo;
  matchKeys: Set<string>; // `${promptId}|${word}`
  matchWords: Set<string>;
  selectedWord: string | null;
}

/** heat_map: words (grouped by semantic cluster) × prompts, cell colour = probability. */
export function HeatMap({ prompts, predictions, info, matchKeys, matchWords, selectedWord }: Props) {
  const cell = new Map(predictions.map((r) => [`${r.promptId}|${r.word}`, r]));
  const total = d3.rollup(predictions, (v) => d3.sum(v, (r) => r.probability), (r) => r.word);
  const words = [...total.keys()].sort((a, b) => {
    const ca = info.byWord.get(a)?.clusterId ?? 999, cb = info.byWord.get(b)?.clusterId ?? 999;
    return ca - cb || total.get(b)! - total.get(a)!;
  });
  const maxP = d3.max(predictions, (r) => r.probability) ?? 1;
  const color = d3.scaleSequential(d3.interpolateBlues).domain([0, Math.sqrt(maxP)]);

  const rowH = 16, colW = 54, left = 210, top = 92;
  const width = left + prompts.length * colW + 10;
  const height = top + words.length * rowH + 10;
  if (!words.length) return <div className="empty">No predictions match the current filters.</div>;

  // cluster bands
  const bands: { label: string; color: string; start: number; end: number }[] = [];
  words.forEach((w, i) => {
    const a = info.byWord.get(w);
    const label = a?.clusterLabel ?? 'not in taxonomy';
    const last = bands[bands.length - 1];
    if (last && last.label === label) last.end = i;
    else bands.push({ label, color: info.color(w), start: i, end: i });
  });

  return (
    <svg width={width} height={height} className="heatmap">
      {prompts.map((p, j) => (
        <g key={p.id} transform={`translate(${left + j * colW + colW / 2},${top - 6}) rotate(-40)`}>
          <text className="col-label">
            <title>{p.text}</title>
            {promptShortName(p)}
          </text>
        </g>
      ))}
      {bands.map((b) => (
        <g key={b.label + b.start}>
          <rect x={0} y={top + b.start * rowH} width={6} height={(b.end - b.start + 1) * rowH - 1} fill={b.color} />
          <text x={10} y={top + b.start * rowH + 12} className="band-label">
            <title>{b.label}</title>
            {b.label.length > 18 ? b.label.slice(0, 17) + '…' : b.label}
          </text>
          <line x1={0} x2={width} y1={top + b.start * rowH} y2={top + b.start * rowH} className="band-sep" />
        </g>
      ))}
      {words.map((w, i) => {
        const y = top + i * rowH;
        const hl = matchWords.has(w);
        return (
          <g key={w}>
            {(hl || w === selectedWord) && <rect x={left - 85} y={y} width={width - left + 85} height={rowH} className={hl ? 'row-match' : 'row-selected'} />}
            <text x={left - 6} y={y + 12} textAnchor="end" className={'row-label' + (hl ? ' match' : '')}>
              {w}
            </text>
            {prompts.map((p, j) => {
              const r = cell.get(`${p.id}|${w}`);
              const isMatch = matchKeys.has(`${p.id}|${w}`);
              return (
                <rect
                  key={p.id}
                  x={left + j * colW + 1}
                  y={y + 1}
                  width={colW - 2}
                  height={rowH - 2}
                  fill={r ? color(Math.sqrt(r.probability)) : '#f4f4f4'}
                  stroke={isMatch ? '#e8590c' : 'none'}
                  strokeWidth={isMatch ? 2 : 0}
                >
                  <title>{r ? `${w} · ${p.text}\nrank ${r.rank}, p = ${r.probability.toFixed(4)}` : `${w} not in top-k for ${p.text}`}</title>
                </rect>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}
