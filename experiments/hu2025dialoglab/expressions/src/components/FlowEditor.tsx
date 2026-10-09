// Process 1, [human compose] scenes* -> snippet_flow (graph) and [human specify] snippet_settings*
import { useRef, useState } from 'react';
import type { Scene, SnippetFlow, SnippetSettings } from '../../shared/types.ts';
import { defaultSnippet, uid } from '../draft.ts';

interface Props {
  flow: SnippetFlow;
  scenes: Scene[];
  settings: SnippetSettings[];
  onChange: (flow: SnippetFlow, settings: SnippetSettings[]) => void;
}

const W = 170;
const H = 58;

export default function FlowEditor({ flow, scenes, settings, onChange }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [addScene, setAddScene] = useState<string>('');
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);

  const sceneName = (id: string) => scenes.find((s) => s.id === id)?.name ?? '(missing scene)';
  const settingsOf = (id: string) => settings.find((s) => s.nodeId === id);
  const setFlow = (f: SnippetFlow) => onChange(f, settings);

  const addNode = () => {
    const sceneId = addScene || scenes[0]?.id;
    if (!sceneId) return;
    const id = uid('node');
    const x = 20 + (flow.nodes.length % 4) * (W + 40);
    const y = 20 + Math.floor(flow.nodes.length / 4) * (H + 50);
    onChange(
      { ...flow, startNodeId: flow.startNodeId ?? id, nodes: [...flow.nodes, { id, sceneId, x, y }] },
      [...settings, defaultSnippet(id, sceneName(sceneId))],
    );
    setSelected(id);
  };
  const removeNode = (id: string) => {
    onChange(
      {
        startNodeId: flow.startNodeId === id ? flow.nodes.find((n) => n.id !== id)?.id ?? null : flow.startNodeId,
        nodes: flow.nodes.filter((n) => n.id !== id),
        edges: flow.edges.filter((e) => e.from !== id && e.to !== id),
      },
      settings.filter((s) => s.nodeId !== id),
    );
    setSelected(null);
  };
  const clickNode = (id: string) => {
    if (linkFrom && linkFrom !== id) {
      if (!flow.edges.some((e) => e.from === linkFrom && e.to === id))
        setFlow({ ...flow, edges: [...flow.edges, { id: uid('edge'), from: linkFrom, to: id, condition: '' }] });
      setLinkFrom(null);
    }
    setSelected(id);
  };
  const pt = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const sel = selected ? flow.nodes.find((n) => n.id === selected) : null;
  const selSettings = sel ? settingsOf(sel.id) : undefined;
  const updSettings = (s: SnippetSettings) => onChange(flow, settings.map((x) => (x.nodeId === s.nodeId ? s : x)));
  const height = Math.max(180, ...flow.nodes.map((n) => n.y + H + 20));

  return (
    <div className="flow">
      <div className="flow-canvas">
        <div className="toolbar">
          <b>Snippet flow</b>
          <select value={addScene} onChange={(e) => setAddScene(e.target.value)}>
            {scenes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button onClick={addNode} disabled={!scenes.length}>
            + Add snippet from scene
          </button>
          {linkFrom && <span className="tag warn">Click the snippet to link to… <button className="link" onClick={() => setLinkFrom(null)}>cancel</button></span>}
        </div>
        <svg
          ref={svgRef}
          width="100%"
          height={height}
          onPointerMove={(e) => {
            if (!drag) return;
            const p = pt(e);
            setFlow({ ...flow, nodes: flow.nodes.map((n) => (n.id === drag.id ? { ...n, x: Math.max(0, p.x - drag.dx), y: Math.max(0, p.y - drag.dy) } : n)) });
          }}
          onPointerUp={() => setDrag(null)}
          onPointerLeave={() => setDrag(null)}
        >
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M0 0L10 5L0 10z" fill="#6b7280" />
            </marker>
          </defs>
          {flow.edges.map((e) => {
            const a = flow.nodes.find((n) => n.id === e.from);
            const b = flow.nodes.find((n) => n.id === e.to);
            if (!a || !b) return null;
            const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
            const back = x2 < x1;
            const d = back
              ? `M${a.x + W / 2} ${a.y + H} C ${a.x + W / 2} ${a.y + H + 60}, ${b.x + W / 2} ${b.y + H + 60}, ${b.x + W / 2} ${b.y + H}`
              : `M${x1} ${y1} C ${x1 + 40} ${y1}, ${x2 - 40} ${y2}, ${x2} ${y2}`;
            return (
              <g key={e.id}>
                <path d={d} stroke="#6b7280" strokeWidth={2} fill="none" markerEnd="url(#arrow)" />
                {e.condition && (
                  <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 6 + (back ? 50 : 0)} textAnchor="middle" className="edge-label">
                    “{e.condition}”
                  </text>
                )}
              </g>
            );
          })}
          {flow.nodes.map((n) => {
            const s = settingsOf(n.id);
            return (
              <g
                key={n.id}
                transform={`translate(${n.x},${n.y})`}
                className={`node ${selected === n.id ? 'sel' : ''}`}
                onPointerDown={(e) => {
                  const p = pt(e);
                  setDrag({ id: n.id, dx: p.x - n.x, dy: p.y - n.y });
                  clickNode(n.id);
                }}
              >
                <rect width={W} height={H} rx={10} />
                {flow.startNodeId === n.id && <text x={8} y={-6} className="start">▶ start</text>}
                <text x={10} y={22} className="t1">{(s?.title || sceneName(n.sceneId)).slice(0, 22)}</text>
                <text x={10} y={42} className="t2">{sceneName(n.sceneId).slice(0, 18)} · {s?.maxTurns ?? '?'} turns</text>
              </g>
            );
          })}
        </svg>
        {flow.nodes.length === 0 && <p className="hint">Add snippets from your scenes, then link them to define the order of the conversation.</p>}
      </div>
      <div className="flow-side">
        {sel && selSettings ? (
          <div className="form">
            <h4>Snippet settings</h4>
            <label>
              Title
              <input value={selSettings.title} onChange={(e) => updSettings({ ...selSettings, title: e.target.value })} />
            </label>
            <label>
              Scene
              <select value={sel.sceneId} onChange={(e) => setFlow({ ...flow, nodes: flow.nodes.map((n) => (n.id === sel.id ? { ...n, sceneId: e.target.value } : n)) })}>
                {scenes.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Goal of this snippet
              <textarea rows={2} value={selSettings.goal} onChange={(e) => updSettings({ ...selSettings, goal: e.target.value })} />
            </label>
            <label>
              Opening
              <input value={selSettings.opening} onChange={(e) => updSettings({ ...selSettings, opening: e.target.value })} placeholder="How the snippet starts" />
            </label>
            <label>
              Ends when
              <input value={selSettings.endCondition} onChange={(e) => updSettings({ ...selSettings, endCondition: e.target.value })} placeholder="Told to the agents" />
            </label>
            <label>
              Turn budget
              <input type="number" min={1} max={40} value={selSettings.maxTurns} onChange={(e) => updSettings({ ...selSettings, maxTurns: Math.max(1, Number(e.target.value)) })} />
            </label>
            <div className="row">
              <button onClick={() => setLinkFrom(sel.id)}>Link to…</button>
              <button onClick={() => setFlow({ ...flow, startNodeId: sel.id })} disabled={flow.startNodeId === sel.id}>
                Set as start
              </button>
              <button className="danger" onClick={() => removeNode(sel.id)}>
                Delete
              </button>
            </div>
            <h4>Outgoing transitions</h4>
            {flow.edges.filter((e) => e.from === sel.id).length === 0 && <p className="hint">None: the conversation ends after this snippet.</p>}
            {flow.edges
              .filter((e) => e.from === sel.id)
              .map((e) => (
                <div key={e.id} className="row edge-row">
                  <span>→ {settingsOf(e.to)?.title || e.to}</span>
                  <input
                    placeholder="keyword (empty = when turn budget is used)"
                    value={e.condition}
                    onChange={(ev) => setFlow({ ...flow, edges: flow.edges.map((x) => (x.id === e.id ? { ...x, condition: ev.target.value } : x)) })}
                  />
                  <button className="small danger" onClick={() => setFlow({ ...flow, edges: flow.edges.filter((x) => x.id !== e.id) })}>
                    ✕
                  </button>
                </div>
              ))}
          </div>
        ) : (
          <p className="hint">Select a snippet to edit its settings and transitions.</p>
        )}
      </div>
    </div>
  );
}
