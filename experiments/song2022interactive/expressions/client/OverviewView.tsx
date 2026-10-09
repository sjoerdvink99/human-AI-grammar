import type { Graph, OverviewPoint } from '../shared/types';

const SCENE_COLORS = ['#4e79a7', '#f28e2b', '#59a14f', '#e15759', '#76b7b2', '#b07aa1', '#edc948'];

export function sceneColor(scenes: string[], s: string) {
  return SCENE_COLORS[Math.max(0, scenes.indexOf(s)) % SCENE_COLORS.length];
}

/** (database_overview_1: artifact visual) — scatter of PCA-projected match embeddings; click = [human select] source graph. */
export function OverviewView({ points, db, selected, onSelect, highlightIds }: {
  points: OverviewPoint[];
  db: Graph[];
  selected: string | null;
  onSelect: (id: string) => void;
  highlightIds?: Set<string>;
}) {
  const W = 380, H = 260, pad = 18;
  const scenes = [...new Set(db.map((g) => g.scene))];
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const sx = (x: number) => pad + ((x - x0) / (x1 - x0 || 1)) * (W - 2 * pad);
  const sy = (y: number) => pad + ((y - y0) / (y1 - y0 || 1)) * (H - 2 * pad);
  return (
    <div>
      <svg width={W} height={H} className="overview">
        {points.map((p) => (
          <circle
            key={p.graphId}
            cx={sx(p.x)}
            cy={sy(p.y)}
            r={p.graphId === selected ? 8 : 5}
            fill={sceneColor(scenes, p.scene)}
            stroke={p.graphId === selected ? '#000' : highlightIds?.has(p.graphId) ? '#d00' : '#fff'}
            strokeWidth={p.graphId === selected || highlightIds?.has(p.graphId) ? 2.5 : 1}
            onClick={() => onSelect(p.graphId)}
            style={{ cursor: 'pointer' }}
          >
            <title>{`${p.graphId} (${p.scene})`}</title>
          </circle>
        ))}
      </svg>
      <div className="legend">
        {scenes.map((s) => (
          <span key={s}><i style={{ background: sceneColor(scenes, s) }} />{s}</span>
        ))}
        {highlightIds && highlightIds.size > 0 && <span><i style={{ background: '#fff', border: '2px solid #d00' }} />current matches</span>}
      </div>
      <select className="graph-select" value={selected ?? ''} onChange={(e) => onSelect(e.target.value)}>
        <option value="" disabled>…or pick a graph by name</option>
        {db.map((g) => <option key={g.id} value={g.id}>{g.id} ({g.nodes.length} nodes)</option>)}
      </select>
    </div>
  );
}
