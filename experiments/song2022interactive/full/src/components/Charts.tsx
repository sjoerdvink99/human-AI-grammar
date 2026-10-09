import type { DatabaseOverview } from '../../shared/types';
import { categoryColor } from '../colors';

/** Horizontal bars; optional `highlight` value drawn on top of the total (e.g. matches vs database). */
export function Bars({ title, rows, width = 240, colorOf }: {
  title: string;
  rows: { key: string; value: number; highlight?: number }[];
  width?: number;
  colorOf?: (k: string) => string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  const lw = 78;
  const bh = 14;
  return (
    <div className="chart">
      <div className="chart-title">{title}</div>
      <svg width={width} height={rows.length * (bh + 4)}>
        {rows.map((r, i) => {
          const w = ((width - lw - 30) * r.value) / max;
          const hw = r.highlight != null ? ((width - lw - 30) * r.highlight) / max : null;
          const c = colorOf?.(r.key) ?? '#5b6cf0';
          return (
            <g key={r.key} transform={`translate(0 ${i * (bh + 4)})`}>
              <text x={lw - 6} y={bh - 3} fontSize={11} textAnchor="end" fill="#444">{r.key}</text>
              <rect x={lw} y={0} width={w} height={bh} rx={2} fill={c} opacity={hw != null ? 0.22 : 0.85} />
              {hw != null && <rect x={lw} y={0} width={hw} height={bh} rx={2} fill={c} />}
              <text x={lw + Math.max(w, hw ?? 0) + 4} y={bh - 3} fontSize={11} fill="#666">
                {r.highlight != null ? `${r.highlight}/${r.value}` : r.value}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Scatter of the 2-D projection of match embeddings (structural similarity). */
export function SimilarityScatter({ overview, size = 260, selectedId, highlightIds, onSelect }: {
  overview: DatabaseOverview;
  size?: number;
  selectedId?: string | null;
  highlightIds?: Set<string>;
  onSelect?: (graphId: string) => void;
}) {
  const xs = overview.points.map((p) => p.x);
  const ys = overview.points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = 14;
  const sx = (x: number) => pad + ((x - x0) / (x1 - x0 || 1)) * (size - 2 * pad);
  const sy = (y: number) => pad + ((y - y0) / (y1 - y0 || 1)) * (size - 2 * pad);
  const maxSize = Math.max(...overview.points.map((p) => p.size));
  return (
    <svg width={size} height={size} className="scatter">
      <rect x={0} y={0} width={size} height={size} fill="#fafbfc" stroke="#e3e6ea" />
      {overview.points.map((p) => {
        const dim = highlightIds && !highlightIds.has(p.graphId);
        const sel = p.graphId === selectedId;
        return (
          <g key={p.graphId} onClick={() => onSelect?.(p.graphId)} style={{ cursor: onSelect ? 'pointer' : undefined }}>
            <circle cx={sx(p.x)} cy={sy(p.y)} r={3 + (5 * p.size) / maxSize} fill={categoryColor(p.category)}
              opacity={dim ? 0.15 : 0.85} stroke={sel ? '#111' : '#fff'} strokeWidth={sel ? 2.5 : 1} />
            <title>{`${p.graphId} · ${p.category} · ${p.size} nodes`}</title>
          </g>
        );
      })}
    </svg>
  );
}

export function CategoryLegend({ categories }: { categories: string[] }) {
  return (
    <div className="legend">
      {categories.map((c) => (
        <span key={c}><i style={{ background: categoryColor(c) }} />{c}</span>
      ))}
    </div>
  );
}
