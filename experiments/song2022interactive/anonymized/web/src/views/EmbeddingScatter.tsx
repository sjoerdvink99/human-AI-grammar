// r4: (artifact visual) — 2-D projection of graph embeddings r2. Clicking a dot = P2 [human select] → r5.
import { scaleLinear } from 'd3';
import { useState } from 'react';
import type { Graph, ProjectedPoint } from '../../../shared/types.ts';
import { GraphDraw } from './GraphDraw.tsx';

const FAMILY_COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#b07aa1', '#76b7b2', '#edc948', '#9c755f'];

export function EmbeddingScatter({
  r1,
  r4,
  selectedId,
  matchedIds,
  onSelect,
}: {
  r1: Graph[];
  r4: ProjectedPoint[];
  selectedId?: string;
  matchedIds?: Set<string>;
  onSelect: (g: Graph) => void;
}) {
  const W = 380;
  const H = 300;
  const [hover, setHover] = useState<{ g: Graph; x: number; y: number } | null>(null);
  const byId = new Map(r1.map((g) => [g.id, g]));
  const families = [...new Set(r1.map((g) => g.family))];
  const color = (f: string) => FAMILY_COLORS[families.indexOf(f) % FAMILY_COLORS.length];
  const xs = r4.map((p) => p.x);
  const ys = r4.map((p) => p.y);
  const sx = scaleLinear().domain([Math.min(...xs), Math.max(...xs)]).nice().range([20, W - 20]);
  const sy = scaleLinear().domain([Math.min(...ys), Math.max(...ys)]).nice().range([H - 20, 20]);
  return (
    <div className="scatter">
      <svg width={W} height={H}>
        <rect width={W} height={H} fill="#fafbfc" stroke="#e3e6ea" />
        {r4.map((p) => {
          const g = byId.get(p.graphId);
          if (!g) return null;
          const sel = g.id === selectedId;
          const dim = matchedIds && !matchedIds.has(g.id);
          return (
            <circle
              key={p.graphId}
              cx={sx(p.x)}
              cy={sy(p.y)}
              r={sel ? 8 : 6}
              fill={color(g.family)}
              stroke={sel ? '#111' : matchedIds?.has(g.id) ? '#111' : '#fff'}
              strokeWidth={sel ? 2.5 : 1.2}
              opacity={dim ? 0.3 : 0.9}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelect(g)}
              onMouseEnter={() => setHover({ g, x: sx(p.x), y: sy(p.y) })}
              onMouseLeave={() => setHover(null)}
            />
          );
        })}
      </svg>
      {hover && (
        <div className="tooltip" style={{ left: Math.min(hover.x + 12, W - 140), top: hover.y + 12 }}>
          <div className="tt-title">
            {hover.g.id} · {hover.g.name}
          </div>
          <GraphDraw graph={hover.g} width={120} height={100} />
        </div>
      )}
      <div className="legend">
        {families.map((f) => (
          <span key={f}>
            <i style={{ background: color(f) }} /> {f}
          </span>
        ))}
        {matchedIds && <span className="muted">· outlined = in current matches</span>}
      </div>
    </div>
  );
}
