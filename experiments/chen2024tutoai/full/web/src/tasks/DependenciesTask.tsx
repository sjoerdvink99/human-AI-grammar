// P4.6 [tool_2 compose]: steps_2 + step_objects_2 -> dependencies_2
// P4.7 [human modify]:   dependencies_2 -> dependencies_3
import { useEffect, useState } from 'react';
import { getState, setState, useAppState } from '../store';
import { composeDependencies, layers, sameGraph, wouldCreateCycle } from '../lib/graph';
import type { Dependencies } from '../types';

export function DependenciesTask() {
  const s = useAppState();
  const [pending, setPending] = useState<Dependencies | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  // tool_2 compose runs when the creator reaches this task, on the edited steps/associations.
  useEffect(() => {
    const st = getState();
    const d2 = composeDependencies(st.steps_2 ?? [], st.step_objects_2 ?? []);
    const creatorEdited = st.dependencies_3 && st.dependencies_2 && !sameGraph(st.dependencies_3, st.dependencies_2);
    if (!creatorEdited) setState({ dependencies_2: d2, dependencies_3: structuredClone(d2) });
    else if (!sameGraph(d2, st.dependencies_2!)) setPending(d2);
  }, []);

  const deps = s.dependencies_3 ?? { nodes: [], edges: [] };
  const steps = [...(s.steps_2 ?? [])].sort((a, b) => a.start - b.start);
  const num = new Map(steps.map((x, i) => [x.id, i + 1]));
  const desc = new Map(steps.map((x) => [x.id, x.description]));
  // keep nodes in sync with edited steps
  const nodes = steps.map((x) => x.id);
  const edges = deps.edges.filter((e) => num.has(e.from) && num.has(e.to));
  const g: Dependencies = { nodes, edges };

  const setEdges = (es: typeof edges) => setState({ dependencies_3: { nodes, edges: es } });
  const toggle = (a: string, b: string) => {
    if (a === b) return;
    if (edges.some((e) => e.from === a && e.to === b)) { setEdges(edges.filter((e) => !(e.from === a && e.to === b))); setMsg(null); return; }
    if (wouldCreateCycle(g, a, b)) { setMsg(`Step ${num.get(b)} → ${num.get(a)} already exists via other steps, so this edge would create a cycle.`); return; }
    setEdges([...edges, { from: a, to: b, reason: 'creator' }]);
    setMsg(null);
  };

  const L = layers(g);
  const cols: Record<number, string[]> = {};
  nodes.forEach((n) => (cols[L[n]] ??= []).push(n));
  const maxRows = Math.max(1, ...Object.values(cols).map((c) => c.length));
  const CW = 170, RH = 70, NW = 140, NH = 44;
  const pos: Record<string, { x: number; y: number }> = {};
  Object.entries(cols).forEach(([c, ns]) => ns.forEach((n, i) => (pos[n] = { x: 20 + Number(c) * CW, y: 20 + (i + (maxRows - ns.length) / 2) * RH })));
  const W = 40 + Math.max(0, Object.keys(cols).length - 1) * CW + NW;
  const H = 40 + (maxRows - 1) * RH + NH;

  return (
    <div>
      <p className="muted">An arrow A → B means step B depends on step A. Click a step, then another step, to add or remove that arrow. Click an arrow to delete it.</p>
      {pending && (
        <div className="banner">
          Your edited steps or object links changed the automatic graph.
          <button onClick={() => { setState({ dependencies_2: pending, dependencies_3: structuredClone(pending) }); setPending(null); }}>Replace with recomputed graph</button>
          <button className="link" onClick={() => { setState({ dependencies_2: pending }); setPending(null); }}>Keep my edits</button>
        </div>
      )}
      {from && <div className="banner">Selected step {num.get(from)}: click the step that depends on it. <button className="link" onClick={() => setFrom(null)}>cancel</button></div>}
      {msg && <div className="error small">{msg}</div>}
      <div className="graph-wrap">
        <svg width={W} height={H} className="graph">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="#64748b" /></marker>
          </defs>
          {edges.map((e) => {
            const a = pos[e.from], b = pos[e.to];
            const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2;
            const back = x2 <= x1;
            const d = back ? `M${a.x + NW / 2},${a.y + NH} C${a.x + NW / 2},${a.y + NH + 40} ${b.x + NW / 2},${b.y + NH + 40} ${b.x + NW / 2},${b.y + NH}` : `M${x1},${y1} C${x1 + 40},${y1} ${x2 - 40},${y2} ${x2},${y2}`;
            return (
              <g key={e.from + e.to} className={'edge ' + (e.reason ?? '')} onClick={() => toggle(e.from, e.to)}>
                <path d={d} className="hit" />
                <path d={d} className="line" markerEnd="url(#arrow)" />
                <title>{`step ${num.get(e.from)} → step ${num.get(e.to)} (${e.reason ?? ''}) — click to delete`}</title>
              </g>
            );
          })}
          {nodes.map((n) => (
            <g key={n} transform={`translate(${pos[n].x},${pos[n].y})`} className={'node' + (from === n ? ' selected' : '')}
              onClick={() => { if (!from) setFrom(n); else { toggle(from, n); setFrom(null); } }}>
              <rect width={NW} height={NH} rx={8} />
              <text x={8} y={18} className="num">Step {num.get(n)}</text>
              <text x={8} y={34} className="desc">{(desc.get(n) ?? '').slice(0, 22)}{(desc.get(n) ?? '').length > 22 ? '…' : ''}</text>
              <title>{desc.get(n)}</title>
            </g>
          ))}
        </svg>
      </div>
      <h4>Depends on…</h4>
      <table className="matrix small">
        <tbody>
          {steps.map((st) => (
            <tr key={st.id}>
              <td>Step {num.get(st.id)} <span className="muted">{st.description}</span></td>
              <td>
                {steps.filter((p) => p.id !== st.id).map((p) => (
                  <label key={p.id} className="dep-check">
                    <input type="checkbox" checked={edges.some((e) => e.from === p.id && e.to === st.id)} onChange={() => toggle(p.id, st.id)} />{num.get(p.id)}
                  </label>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
