import { useState } from 'react';
import type { DependencyGraph } from '../../../server/types.ts';
import type { Current } from '../../../server/current.ts';
import type { ProjectView } from '../api';
import type { Edit } from './Editor';

interface Props {
  project: ProjectView;
  cur: Current;
  edit: Edit;
  ready: boolean;
  onRecompose: () => void;
}

const W = 170, H = 48, GX = 70, GY = 18, TOP = 44;

function reachable(g: DependencyGraph, from: string, to: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const n = stack.pop()!;
    if (n === to) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    for (const e of g.edges) if (e.from === n) stack.push(e.to);
  }
  return false;
}

/** dependencies_1/2/3 as a node-link view. [tool_2 compose] via "Recompose"; [human modify] by clicking
 *  two steps to add an edge or clicking an edge to remove it. */
export default function DependencyGraphView({ project, cur, edit, ready, onRecompose }: Props) {
  const [source, setSource] = useState<string | null>(null);
  const [hoverEdge, setHoverEdge] = useState<number | null>(null);
  const g = cur.dependencies;
  const steps = cur.steps;
  const objName = new Map(cur.objects.map((o) => [o.id, o.name]));

  // Layered layout: column = longest path from a root, rows in video order.
  const depth = new Map(steps.map((s) => [s.id, 0]));
  for (let i = 0; i < steps.length; i++)
    for (const e of g.edges) depth.set(e.to, Math.max(depth.get(e.to) ?? 0, Math.min(steps.length, (depth.get(e.from) ?? 0) + 1)));
  const cols = new Map<number, string[]>();
  for (const s of steps) cols.set(depth.get(s.id)!, [...(cols.get(depth.get(s.id)!) ?? []), s.id]);
  const pos = new Map<string, { x: number; y: number }>();
  for (const [d, ids] of cols) ids.forEach((id, i) => pos.set(id, { x: 12 + d * (W + GX), y: TOP + i * (H + GY) }));
  const width = 24 + (Math.max(0, ...cols.keys()) + 1) * (W + GX) - GX;
  const height = TOP + 12 + Math.max(1, ...[...cols.values()].map((c) => c.length)) * (H + GY) - GY;

  const setGraph = (edges: DependencyGraph['edges']) => edit({ dependencies_3: { nodes: steps.map((s) => s.id), edges } });

  const clickNode = (id: string) => {
    if (!ready) return;
    if (!source) return setSource(id);
    if (source === id) return setSource(null);
    if (g.edges.some((e) => e.from === source && e.to === id)) return setSource(null);
    if (reachable(g, id, source)) {
      alert('That edge would create a cycle.');
      return setSource(null);
    }
    setGraph([...g.edges, { from: source, to: id, objects: [], manual: true }]);
    setSource(null);
  };
  const removeEdge = (i: number) => ready && setGraph(g.edges.filter((_, j) => j !== i));

  const versionLabel = { 1: 'dependencies_1 · composed after extraction', 2: 'dependencies_2 · recomposed from your object edits', 3: 'dependencies_3 · edited by you' }[cur.dependenciesVersion];

  return (
    <>
      <div className="panel-head">
        <h2>Step dependencies</h2>
        <span className="muted">{project.dependencies_1 ? versionLabel : 'waiting for steps and objects…'}</span>
        <button className="small" disabled={!ready} onClick={onRecompose} title="Rebuild the graph from the steps' objects">
          Recompose from objects
        </button>
      </div>
      <p className="muted hint">
        An arrow means a step continues work on an object from an earlier step. Click a step, then another step, to add an
        arrow; click an arrow to remove it.{source && <b> Now click the step that depends on the selected one.</b>}
      </p>
      <div className="graph-scroll">
        <svg width={width} height={height} className="dep-graph">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M0,0 L10,5 L0,10 z" fill="#7a8190" />
            </marker>
          </defs>
          {g.edges.map((e, i) => {
            const a = pos.get(e.from), b = pos.get(e.to);
            if (!a || !b) return null;
            const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
            const back = x2 <= x1;
            const skip = x2 - x1 > GX + 1; // jumps over a column: arc above the nodes
            const d = back
              ? `M${a.x + W / 2},${a.y + H} C${a.x + W / 2},${a.y + H + 40} ${b.x + W / 2},${b.y - 40} ${b.x + W / 2},${b.y}`
              : skip
                ? `M${a.x + W / 2},${a.y} C${a.x + W / 2},${Math.min(a.y, b.y) - TOP} ${b.x + W / 2},${Math.min(a.y, b.y) - TOP} ${b.x + W / 2},${b.y}`
                : `M${x1},${y1} C${x1 + 35},${y1} ${x2 - 35},${y2} ${x2},${y2}`;
            const label = e.objects.map((o) => objName.get(o) ?? o).join(', ');
            return (
              <g key={`${e.from}-${e.to}`} className={`edge ${e.manual ? 'manual' : ''} ${hoverEdge === i ? 'hover' : ''}`} onMouseEnter={() => setHoverEdge(i)} onMouseLeave={() => setHoverEdge(null)} onClick={() => removeEdge(i)}>
                <path d={d} className="hit" />
                <path d={d} className="line" markerEnd="url(#arrow)" />
                <title>{`${label || 'manual dependency'} — click to remove`}</title>
                {hoverEdge === i && label && (
                  <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6} textAnchor="middle" className="edge-label">
                    {label}
                  </text>
                )}
              </g>
            );
          })}
          {steps.map((s, i) => {
            const p = pos.get(s.id)!;
            const t = s.title.length > 24 ? s.title.slice(0, 23) + '…' : s.title;
            return (
              <g key={s.id} className={`node ${source === s.id ? 'source' : ''}`} onClick={() => clickNode(s.id)}>
                <rect x={p.x} y={p.y} width={W} height={H} rx={9} />
                <text x={p.x + 10} y={p.y + 20} className="node-num">
                  Step {i + 1}
                </text>
                <text x={p.x + 10} y={p.y + 37} className="node-title">
                  {t}
                </text>
                <title>{s.title}</title>
              </g>
            );
          })}
        </svg>
      </div>
    </>
  );
}
