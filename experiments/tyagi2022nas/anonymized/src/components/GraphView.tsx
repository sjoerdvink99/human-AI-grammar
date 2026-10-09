/** Node-link rendering of a DAG (used for r3, r19, r22, r26 and population thumbnails). */
import { Graph } from '../lib/graph';

interface Props {
  graph: Graph;
  size?: number;
  /** colour edges by agreement with this graph: shared, added (green), and ghost edges it lacks (red dashed) */
  compare?: Graph | null;
  weights?: number[][] | null;
  selectedNode?: number | null;
  onNodeClick?: (i: number) => void;
  onEdgeClick?: (i: number, j: number) => void;
  showLabels?: boolean;
}

export function layout(n: number, size: number): [number, number][] {
  const r = size / 2 - (size > 200 ? 60 : 14);
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [size / 2 + r * Math.cos(a), size / 2 + r * Math.sin(a)];
  });
}

export function GraphView({ graph, size = 360, compare, weights, selectedNode, onNodeClick, onEdgeClick, showLabels = true }: Props) {
  const n = graph.nodes.length;
  const pos = layout(n, size);
  const nodeR = size > 200 ? 9 : 3;
  const arrowId = `arrow-${size}`;
  const lines: JSX.Element[] = [];
  const edge = (i: number, j: number, cls: string, key: string, clickable: boolean) => {
    const [x1, y1] = pos[i];
    const [x2, y2] = pos[j];
    const d = Math.hypot(x2 - x1, y2 - y1) || 1;
    const ux = (x2 - x1) / d;
    const uy = (y2 - y1) / d;
    const w = weights?.[i][j];
    lines.push(
      <g key={key} className={`edge ${cls}`} onClick={clickable && onEdgeClick ? () => onEdgeClick(i, j) : undefined}>
        <line x1={x1 + ux * nodeR} y1={y1 + uy * nodeR} x2={x2 - ux * (nodeR + 3)} y2={y2 - uy * (nodeR + 3)} markerEnd={`url(#${arrowId}-${cls})`} />
        {clickable && <line className="hit" x1={x1} y1={y1} x2={x2} y2={y2} />}
        {w !== undefined && w !== null && w !== 0 && size > 200 && (
          <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 3} className="weight">
            {w.toFixed(2)}
          </text>
        )}
      </g>,
    );
  };
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (graph.adj[i][j]) {
        const cls = !compare ? 'plain' : compare.adj[i][j] ? 'shared' : 'added';
        edge(i, j, cls, `e${i}-${j}`, true);
      } else if (compare?.adj[i][j]) edge(i, j, 'missing', `m${i}-${j}`, false);
    }
  return (
    <svg width={size} height={size} className="graph-view" viewBox={`0 0 ${size} ${size}`}>
      <defs>
        {['plain', 'shared', 'added', 'missing'].map((c) => (
          <marker key={c} id={`${arrowId}-${c}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth={size > 200 ? 7 : 4} markerHeight={size > 200 ? 7 : 4} orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" className={`arrow ${c}`} />
          </marker>
        ))}
      </defs>
      {lines}
      {graph.nodes.map((name, i) => (
        <g key={name + i} className={`node ${selectedNode === i ? 'selected' : ''}`} onClick={onNodeClick ? () => onNodeClick(i) : undefined}>
          <circle cx={pos[i][0]} cy={pos[i][1]} r={nodeR} />
          {showLabels && size > 200 && (
            <text x={pos[i][0]} y={pos[i][1] + (pos[i][1] < size / 2 ? -14 : 22)} textAnchor="middle">
              {name}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}
