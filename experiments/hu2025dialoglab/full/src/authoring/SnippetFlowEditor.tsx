// Process 1, [human compose] scenes → snippet_flow and [human specify] → snippet_settings
import { useRef, useState } from 'react';
import type { DesignDraft, SnippetNode } from '../types';
import { flowOrder } from './compose';
import { uid } from '../seed';

const NW = 170;
const NH = 58;

export function SnippetFlowEditor({ draft, setDraft }: { draft: DesignDraft; setDraft: (d: DesignDraft) => void }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [selected, setSelected] = useState<string | null>(draft.flow.nodes[0]?.id ?? null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const flow = draft.flow;
  const order = flowOrder(flow);
  const setFlow = (f: DesignDraft['flow']) => setDraft({ ...draft, flow: f });
  const updateNode = (n: SnippetNode) => setFlow({ ...flow, nodes: flow.nodes.map((x) => (x.id === n.id ? n : x)) });

  const addNode = () => {
    const last = flow.nodes[flow.nodes.length - 1];
    const n: SnippetNode = {
      id: uid('sn'),
      sceneId: draft.scenes[0]?.id ?? '',
      x: last ? last.x + 200 : 20,
      y: last ? last.y : 40,
      settings: { topic: '', turns: 4, style: 'natural, conversational', goal: '' },
    };
    setFlow({ ...flow, nodes: [...flow.nodes, n], edges: last ? [...flow.edges, { from: last.id, to: n.id }] : flow.edges, startId: flow.startId ?? n.id });
    setSelected(n.id);
  };
  const removeNode = (id: string) => {
    setFlow({ nodes: flow.nodes.filter((n) => n.id !== id), edges: flow.edges.filter((e) => e.from !== id && e.to !== id), startId: flow.startId === id ? undefined : flow.startId });
    setSelected(null);
  };

  const drag = (n: SnippetNode, e: React.PointerEvent) => {
    if (linkFrom) return;
    const svg = svgRef.current!;
    const start = { x: e.clientX, y: e.clientY, nx: n.x, ny: n.y };
    const ratio = 1200 / svg.getBoundingClientRect().width;
    let moved = false;
    const move = (ev: PointerEvent) => {
      moved = true;
      updateNodeRef.current({ ...n, x: Math.max(0, start.nx + (ev.clientX - start.x) * ratio), y: Math.max(0, start.ny + (ev.clientY - start.y) * ratio) });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!moved) setSelected(n.id);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const updateNodeRef = useRef(updateNode);
  updateNodeRef.current = updateNode;

  const clickNode = (id: string) => {
    if (linkFrom) {
      if (linkFrom !== id && !flow.edges.some((e) => e.from === linkFrom && e.to === id)) setFlow({ ...flow, edges: [...flow.edges, { from: linkFrom, to: id }] });
      setLinkFrom(null);
    }
  };

  const node = flow.nodes.find((n) => n.id === selected);
  const sceneName = (id: string) => draft.scenes.find((s) => s.id === id)?.name ?? '(missing scene)';
  const height = Math.max(160, ...flow.nodes.map((n) => n.y + NH + 30));

  return (
    <div className="panel flow-editor">
      <div className="row spread">
        <h3>Conversation flow · snippets</h3>
        <div className="row">
          {linkFrom && <span className="hint">Click a target snippet to connect… <button onClick={() => setLinkFrom(null)}>cancel</button></span>}
          <button onClick={addNode}>+ Snippet</button>
        </div>
      </div>
      <svg ref={svgRef} viewBox={`0 0 1200 ${height}`} className="flow-canvas" style={{ height }}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#667" />
          </marker>
        </defs>
        {flow.edges.map((e, i) => {
          const a = flow.nodes.find((n) => n.id === e.from);
          const b = flow.nodes.find((n) => n.id === e.to);
          if (!a || !b) return null;
          const x1 = a.x + NW;
          const y1 = a.y + NH / 2;
          const x2 = b.x;
          const y2 = b.y + NH / 2;
          const mx = (x1 + x2) / 2;
          return (
            <path
              key={i}
              d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`}
              className="edge"
              markerEnd="url(#arrow)"
              onClick={() => setFlow({ ...flow, edges: flow.edges.filter((_, j) => j !== i) })}
            >
              <title>Click to remove link</title>
            </path>
          );
        })}
        {flow.nodes.map((n) => {
          const idx = order.indexOf(n.id);
          return (
            <g key={n.id} transform={`translate(${n.x},${n.y})`} className={`node ${selected === n.id ? 'sel' : ''} ${idx < 0 ? 'unreachable' : ''}`} onPointerDown={(e) => drag(n, e)} onClick={() => clickNode(n.id)}>
              <rect width={NW} height={NH} rx={8} />
              <text x={10} y={20} className="node-title">
                {idx >= 0 ? `${idx + 1}. ` : '— '}
                {(n.settings.topic || 'untitled').slice(0, 22)}
                {n.settings.topic.length > 22 ? '…' : ''}
              </text>
              <text x={10} y={38} className="node-sub">
                {sceneName(n.sceneId).slice(0, 18)} · {n.settings.turns} turns
              </text>
              {flow.startId === n.id && (
                <text x={NW - 30} y={50} className="node-sub">
                  start
                </text>
              )}
              <circle
                cx={NW}
                cy={NH / 2}
                r={7}
                className="port"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setLinkFrom(n.id);
                }}
              >
                <title>Connect to another snippet</title>
              </circle>
            </g>
          );
        })}
      </svg>
      {node ? (
        <div className="form snippet-form">
          <label>
            Scene
            <select value={node.sceneId} onChange={(e) => updateNode({ ...node, sceneId: e.target.value })}>
              {draft.scenes.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <label className="wide">
            Topic
            <input value={node.settings.topic} onChange={(e) => updateNode({ ...node, settings: { ...node.settings, topic: e.target.value } })} />
          </label>
          <label>
            Length (turns)
            <input type="number" min={1} max={40} value={node.settings.turns} onChange={(e) => updateNode({ ...node, settings: { ...node.settings, turns: Math.max(1, Math.min(40, +e.target.value || 1)) } })} />
          </label>
          <label>
            Style
            <input value={node.settings.style} onChange={(e) => updateNode({ ...node, settings: { ...node.settings, style: e.target.value } })} />
          </label>
          <label className="wide">
            Goal
            <input value={node.settings.goal} onChange={(e) => updateNode({ ...node, settings: { ...node.settings, goal: e.target.value } })} />
          </label>
          <div className="row">
            <button onClick={() => setFlow({ ...flow, startId: node.id })} disabled={flow.startId === node.id}>
              Make start
            </button>
            <button onClick={() => removeNode(node.id)}>Delete snippet</button>
          </div>
        </div>
      ) : (
        <p className="muted small">Select a snippet to edit its topic, length, style and goal. Click a snippet's ● port, then another snippet, to link them; click a link to remove it.</p>
      )}
    </div>
  );
}
