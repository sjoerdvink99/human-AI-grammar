import { useEffect, useMemo, useState } from 'react';
import {
  END, START, addNode, enumeratePaths, graphToRegex, isUnconstrained, layers, regexToGraph, removeNode, setNodeState,
  toggleEdge, type ConstraintGraph,
} from '../../shared/constraints.ts';
import { STATES, stateById } from '../../shared/states.ts';
import { StateSeq, stateColor } from './StateText.tsx';

export interface GraphVersion {
  graph: ConstraintGraph;
  label: string;
  source: 'example' | 'alternative' | 'visual' | 'regex' | 'revert' | 'init';
}

/**
 * constraint_graph editor — process 4 [human modify] through a node-link view and a regex editor.
 * Both write a new version of the same graph; versions are kept for comparison and revert.
 */
export function GraphEditor({
  versions, current, onEdit, onRevert,
}: {
  versions: GraphVersion[];
  current: number;
  onEdit: (g: ConstraintGraph, source: GraphVersion['source'], label: string) => void;
  onRevert: (i: number) => void;
}) {
  const graph = versions[current].graph;
  const regex = useMemo(() => graphToRegex(graph), [graph]);
  const paths = useMemo(() => enumeratePaths(graph, 16, 12), [graph]);
  const [text, setText] = useState(regex ?? '');
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [newState, setNewState] = useState(0);
  useEffect(() => {
    setText(regex ?? '');
    setErr('');
  }, [regex]);
  useEffect(() => {
    if (sel && sel !== START && !graph.nodes.some((n) => n.id === sel)) setSel(null);
  }, [graph, sel]);

  // layered layout
  const layout = useMemo(() => {
    const lay = layers(graph);
    const maxL = Math.max(0, ...lay.values());
    const byLayer = new Map<number, string[]>();
    for (const n of graph.nodes) {
      const l = lay.get(n.id)!;
      byLayer.set(l, [...(byLayer.get(l) ?? []), n.id]);
    }
    const maxRows = Math.max(1, ...[...byLayer.values()].map((v) => v.length));
    const H = Math.max(140, maxRows * 56 + 40);
    const dx = 62;
    const pos = new Map<string, { x: number; y: number }>();
    pos.set(START, { x: 30, y: H / 2 });
    pos.set(END, { x: 30 + (maxL + 1) * dx, y: H / 2 });
    for (const [l, ids] of byLayer) ids.forEach((id, i) => pos.set(id, { x: 30 + l * dx, y: (H / (ids.length + 1)) * (i + 1) }));
    return { pos, W: 60 + (maxL + 1) * dx, H, lay };
  }, [graph]);

  const edit = (g: ConstraintGraph, label: string) => onEdit(g, 'visual', label);
  const selNode = graph.nodes.find((n) => n.id === sel);
  const targets = [...graph.nodes.map((n) => n.id), END];
  const hasEdge = (a: string, b: string) => graph.edges.some(([x, y]) => x === a && y === b);

  return (
    <div className="graph-editor">
      <h3>Constraint graph <span className="muted">v{current + 1} · {versions[current].label}</span></h3>
      {isUnconstrained(graph) ? (
        <p className="muted">No constraints yet. Add an example (Inspect tab), write a regex below, or add nodes.</p>
      ) : regex === null ? (
        <p className="error">No path from START to END: the graph allows nothing.</p>
      ) : null}
      <div className="graph-svg">
        <svg width={layout.W} height={layout.H}>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#888" />
            </marker>
          </defs>
          {graph.edges.map(([a, b], i) => {
            const p = layout.pos.get(a);
            const q = layout.pos.get(b);
            if (!p || !q) return null;
            let d: string;
            if (a === b) d = `M${p.x - 8},${p.y - 14} C${p.x - 30},${p.y - 55} ${p.x + 30},${p.y - 55} ${p.x + 8},${p.y - 14}`;
            else if (q.x <= p.x) {
              const lift = 40 + Math.abs(p.x - q.x) / 4;
              d = `M${p.x},${p.y - 16} C${p.x},${p.y - lift} ${q.x},${q.y - lift} ${q.x},${q.y - 16}`;
            } else {
              const ang = Math.atan2(q.y - p.y, q.x - p.x);
              const r = 16;
              d = `M${p.x + r * Math.cos(ang)},${p.y + r * Math.sin(ang)} L${q.x - r * Math.cos(ang)},${q.y - r * Math.sin(ang)}`;
            }
            return (
              <g key={i} className="g-edge" onClick={() => edit(toggleEdge(graph, a, b), `removed edge ${a}→${b}`)}>
                <title>click to remove edge</title>
                <path d={d} className="hit" />
                <path d={d} markerEnd="url(#arrow)" className="line" />
              </g>
            );
          })}
          {[START, END].map((id) => {
            const p = layout.pos.get(id)!;
            return (
              <g key={id} className={`g-node term ${sel === id ? 'sel' : ''}`} onClick={() => id === START && setSel(id)}>
                <circle cx={p.x} cy={p.y} r={16} />
                <text x={p.x} y={p.y + 4} textAnchor="middle">
                  {id === START ? 'S' : 'E'}
                </text>
              </g>
            );
          })}
          {graph.nodes.map((n) => {
            const p = layout.pos.get(n.id)!;
            return (
              <g key={n.id} className={`g-node ${sel === n.id ? 'sel' : ''}`} onClick={() => setSel(n.id)}>
                <title>{`${n.id}: state ${n.state} — ${stateById(n.state)?.hint}`}</title>
                <circle cx={p.x} cy={p.y} r={16} style={{ fill: stateColor(n.state) }} />
                <text x={p.x} y={p.y + 4} textAnchor="middle" className="g-label">
                  {n.state}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="node-tools">
        <label>
          Add node with state{' '}
          <select value={newState} onChange={(e) => setNewState(Number(e.target.value))}>
            {STATES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id} — {s.hint}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            const [g, id] = addNode(graph, newState);
            edit(g, `added node ${newState}`);
            setSel(id);
          }}
        >
          Add
        </button>
      </div>

      {sel && (selNode || sel === START) && (
        <div className="node-panel">
          <b>{sel === START ? 'START' : `Node ${sel}`}</b>
          {selNode && (
            <>
              {' '}state{' '}
              <select value={selNode.state} onChange={(e) => edit(setNodeState(graph, sel, Number(e.target.value)), `changed ${sel} state`)}>
                {STATES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.id} — {s.hint}
                  </option>
                ))}
              </select>{' '}
              <button className="danger" onClick={() => edit(removeNode(graph, sel), `removed node ${sel}`)}>
                Delete node
              </button>
            </>
          )}
          <div className="edge-toggles">
            Can be followed by:
            {targets.map((t) => {
              const st = graph.nodes.find((n) => n.id === t)?.state;
              return (
                <label key={t} className="edge-toggle">
                  <input type="checkbox" checked={hasEdge(sel, t)} onChange={() => edit(toggleEdge(graph, sel, t), `toggled edge ${sel}→${t}`)} />
                  {t === END ? 'END' : `${t} (${st})`}
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div className="regex-editor">
        <label>Regular expression over control states</label>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} spellCheck={false} placeholder="e.g. 0 8 1 (9 2)? 11" />
        <div className="row">
          <button
            disabled={text === (regex ?? '')}
            onClick={() => {
              try {
                onEdit(regexToGraph(text), 'regex', 'regex edit');
                setErr('');
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            Apply regex
          </button>
          <span className="muted small">ids, spaces, ( ) | ? * + · empty = unconstrained</span>
        </div>
        {err && <p className="error">{err}</p>}
      </div>

      {paths.length > 0 && (
        <div className="paths">
          <label>Allowed sequences{paths.length >= 12 ? ' (first 12)' : ''}</label>
          {paths.map((p, i) => (
            <div key={i}>
              <StateSeq states={p} />
            </div>
          ))}
        </div>
      )}

      <div className="versions">
        <label>Versions</label>
        <ol>
          {versions.map((v, i) => (
            <li key={i} className={i === current ? 'cur' : ''}>
              <button className="link" onClick={() => onRevert(i)} disabled={i === current} title="revert to this version">
                v{i + 1}
              </button>{' '}
              {v.label} <code className="small">{(graphToRegex(v.graph) ?? 'allows nothing') || 'unconstrained'}</code>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
