// constraint_graph view + [human modify] editor (process 4).
import { useMemo, useState } from 'react';
import { ConstraintGraph, END, START } from '../../shared/types.ts';
import { stateColor } from '../colors.ts';

const NW = 104, NH = 26, COLW = 140, ROWH = 44;

function layout(g: ConstraintGraph) {
  // layer = BFS distance from START; END placed last; unreachable nodes in layer 1.
  const dist: Record<string, number> = { [START]: 0 };
  const queue = [START];
  while (queue.length) {
    const a = queue.shift()!;
    for (const [x, b] of g.edges) if (x === a && b !== END && dist[b] === undefined) { dist[b] = dist[a] + 1; queue.push(b); }
  }
  for (const n of g.nodes) if (dist[n] === undefined && n !== END) dist[n] = 1;
  const maxL = Math.max(0, ...Object.values(dist));
  dist[END] = maxL + 1;
  const layers: string[][] = [];
  for (const n of g.nodes) (layers[dist[n]] ??= []).push(n);
  const pos: Record<string, { x: number; y: number }> = {};
  const maxRows = Math.max(1, ...layers.map((l) => l?.length ?? 0));
  layers.forEach((l, li) => l?.forEach((n, ri) => {
    pos[n] = { x: 10 + li * COLW, y: 10 + (ri + (maxRows - l.length) / 2) * ROWH };
  }));
  return { pos, width: 20 + (maxL + 1) * COLW + NW, height: 20 + maxRows * ROWH };
}

export function GraphView({ graph, vocab, onChange, editable = true }: {
  graph: ConstraintGraph;
  vocab: string[];
  onChange?: (g: ConstraintGraph, how: string) => void;
  editable?: boolean;
}) {
  const [sel, setSel] = useState<string | null>(null);
  const { pos, width, height } = useMemo(() => layout(graph), [graph]);
  const missing = vocab.filter((v) => !graph.nodes.includes(v));

  const clickNode = (n: string) => {
    if (!editable) return;
    if (sel === null) return setSel(n);
    if (sel === n) return setSel(null);
    // toggle edge sel → n
    if (sel === END || n === START) { setSel(n); return; }
    const exists = graph.edges.some(([a, b]) => a === sel && b === n);
    const edges = exists ? graph.edges.filter(([a, b]) => !(a === sel && b === n)) : [...graph.edges, [sel, n] as [string, string]];
    onChange?.({ ...graph, edges }, `${exists ? 'remove' : 'add'} edge ${sel} → ${n}`);
    setSel(null);
  };
  const removeEdge = (a: string, b: string) => {
    if (!editable) return;
    onChange?.({ ...graph, edges: graph.edges.filter(([x, y]) => !(x === a && y === b)) }, `remove edge ${a} → ${b}`);
  };
  const removeNode = (n: string) => {
    onChange?.({ nodes: graph.nodes.filter((x) => x !== n), edges: graph.edges.filter(([a, b]) => a !== n && b !== n) }, `remove node ${n}`);
    setSel(null);
  };
  const addNode = (n: string) => {
    const nodes = [...graph.nodes.filter((x) => x !== END), n, END];
    onChange?.({ ...graph, nodes }, `add node ${n}`);
  };

  return (
    <div className="graphview">
      <svg width={width} height={height}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#777" />
          </marker>
        </defs>
        {graph.edges.map(([a, b]) => {
          const p = pos[a], q = pos[b];
          if (!p || !q) return null;
          const x1 = p.x + NW, y1 = p.y + NH / 2, x2 = q.x, y2 = q.y + NH / 2;
          const back = x2 <= x1;
          const d = back
            ? `M${p.x + NW / 2},${p.y} C${p.x + NW / 2},${p.y - 40} ${q.x + NW / 2},${q.y - 40} ${q.x + NW / 2},${q.y}`
            : `M${x1},${y1} C${x1 + 40},${y1} ${x2 - 40},${y2} ${x2},${y2}`;
          return (
            <path key={`${a}>${b}`} d={d} className="edge" markerEnd="url(#arrow)" onClick={() => removeEdge(a, b)}>
              <title>{a} → {b}{editable ? ' (click to remove)' : ''}</title>
            </path>
          );
        })}
        {graph.nodes.map((n) => pos[n] && (
          <g key={n} transform={`translate(${pos[n].x},${pos[n].y})`} onClick={() => clickNode(n)} className="node">
            <rect width={NW} height={NH} rx={n === START || n === END ? 13 : 4} fill={stateColor(n, vocab)} stroke={sel === n ? '#000' : 'none'} strokeWidth={3} />
            <text x={NW / 2} y={NH / 2 + 4} textAnchor="middle">{n}</text>
          </g>
        ))}
      </svg>
      {editable && (
        <div className="graphtools">
          <span className="hint">{sel ? `Selected ${sel}: click another node to add/remove edge ${sel} → …` : 'Click two nodes to toggle an edge; click an edge to remove it.'}</span>
          {sel && sel !== START && sel !== END && <button onClick={() => removeNode(sel)}>Remove node {sel}</button>}
          {missing.length > 0 && (
            <select value="" onChange={(e) => e.target.value && addNode(e.target.value)}>
              <option value="">+ add state node…</option>
              {missing.map((m) => <option key={m}>{m}</option>)}
            </select>
          )}
        </div>
      )}
    </div>
  );
}
