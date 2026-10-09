// P1: application_goal -> [human decompose] -> subtasks* -> [human compose] -> chain
import { useState } from "react";
import { makeNode } from "../engine/factory";
import type { NodeKind, Subtask } from "../engine/types";
import { getState, setState, uid, useStore } from "../state/store";
import { KIND_META } from "./ChainNodeView";

const KINDS = Object.keys(KIND_META) as NodeKind[];

function addNodeToChain(kind: NodeKind, label: string): string {
  const s = getState();
  // place new nodes in a free row below the existing chain
  const ys = s.chain.nodes.map((n) => n.position.y);
  const y = ys.length ? Math.max(...ys) + 220 : 0;
  const node = makeNode(kind, label, { x: 300, y });
  setState({ chain: { ...s.chain, nodes: [...s.chain.nodes, node] }, selectedNodeId: node.id, tab: "node" });
  return node.id;
}

export function GoalPanel() {
  const goal = useStore((s) => s.application_goal);
  const subtasks = useStore((s) => s.subtasks);
  const nodes = useStore((s) => s.chain.nodes);
  const nodeIds = new Set(nodes.map((n) => n.id));
  const [draft, setDraft] = useState("");

  const update = (id: string, patch: Partial<Subtask>) =>
    setState((s) => ({ subtasks: s.subtasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  const move = (i: number, d: number) =>
    setState((s) => {
      const a = [...s.subtasks];
      const j = i + d;
      if (j < 0 || j >= a.length) return {};
      [a[i], a[j]] = [a[j], a[i]];
      return { subtasks: a };
    });

  const addSubtask = () => {
    if (!draft.trim()) return;
    setState((s) => ({ subtasks: [...s.subtasks, { id: uid("t_"), text: draft.trim(), kind: "llm" }] }));
    setDraft("");
  };

  return (
    <div className="panel-col">
      <section>
        <h3>1 · Application goal</h3>
        <textarea
          rows={3}
          placeholder="What should the chained application do? e.g. 'Suggest songs for a mood and link them on YouTube'"
          value={goal}
          onChange={(e) => setState({ application_goal: e.target.value })}
        />
      </section>

      <section>
        <h3>2 · Decompose into subtasks</h3>
        <p className="hint">Break the goal into steps that one model call or one tool can do.</p>
        <ol className="subtasks">
          {subtasks.map((t, i) => {
            const linked = t.nodeId && nodeIds.has(t.nodeId);
            return (
              <li key={t.id} className={linked ? "linked" : ""}>
                <input value={t.text} onChange={(e) => update(t.id, { text: e.target.value })} />
                <div className="row">
                  <select value={t.kind} onChange={(e) => update(t.id, { kind: e.target.value as NodeKind })}>
                    {KINDS.filter((k) => k !== "input" && k !== "output").map((k) => (
                      <option key={k} value={k}>
                        {KIND_META[k].title}
                      </option>
                    ))}
                  </select>
                  {linked ? (
                    <button onClick={() => setState({ selectedNodeId: t.nodeId!, tab: "node" })}>◉ node</button>
                  ) : (
                    <button
                      className="primary"
                      title="Compose: add this subtask to the chain as a node"
                      onClick={() => update(t.id, { nodeId: addNodeToChain(t.kind, t.text) })}
                    >
                      → node
                    </button>
                  )}
                  <button onClick={() => move(i, -1)} title="Move up">↑</button>
                  <button onClick={() => move(i, 1)} title="Move down">↓</button>
                  <button
                    onClick={() => setState((s) => ({ subtasks: s.subtasks.filter((x) => x.id !== t.id) }))}
                    title="Remove"
                  >
                    ✕
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
        <div className="row">
          <input
            placeholder="Add a subtask…"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addSubtask()}
          />
          <button onClick={addSubtask}>Add</button>
        </div>
      </section>

      <section>
        <h3>3 · Compose the chain</h3>
        <p className="hint">Add nodes, then drag from an output port (right) to an input port (left) to connect them.</p>
        <div className="palette">
          {KINDS.map((k) => (
            <button key={k} style={{ borderLeftColor: KIND_META[k].color }} onClick={() => addNodeToChain(k, KIND_META[k].title)}>
              + {KIND_META[k].title}
              <small>{KIND_META[k].actor}</small>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
