// P2: chain_1 -> [human specify] node_prompt -> [tool_1 extract] input_handles -> [tool_1 modify] chain_2
import { applyHandles, extractHandles } from "../engine/handles";
import type { ChainNode, NodeData, TransformRule } from "../engine/types";
import { getState, setState, useStore } from "../state/store";
import { KIND_META } from "./ChainNodeView";
import { NodeTester } from "./NodeTester";

const csv = (a?: string[]) => (a ?? []).join(", ");
const fromCsv = (s: string) =>
  s
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function NodeEditor() {
  const node = useStore((s) => s.chain.nodes.find((n) => n.id === s.selectedNodeId));
  const version = useStore((s) => s.chain.version);
  if (!node) return <p className="hint pad">Select a node in the canvas to edit its prompt and settings.</p>;

  const set = (patch: Partial<NodeData>) =>
    setState((s) => ({
      chain: { ...s.chain, nodes: s.chain.nodes.map((n) => (n.id === node.id ? { ...n, data: { ...n.data, ...patch } } : n)) },
    }));

  const isPrompt = node.type === "llm" || node.type === "classifier";
  const live = isPrompt ? extractHandles(node.id, node.data.prompt ?? "") : null;
  const applied = node.data.handles ?? [];
  const pendingApply = live && live.handles.join("|") !== applied.join("|");

  /** tool_1 modify: write the extracted input_handles into the chain (chain_1 -> chain_2) */
  const apply = () => {
    if (!live) return;
    setState({ chain: applyHandles(getState().chain, live) });
  };

  return (
    <div className="editor">
      <div className="row between">
        <h3 style={{ color: KIND_META[node.type].color }}>
          {KIND_META[node.type].title} <small className="muted">({KIND_META[node.type].actor})</small>
        </h3>
        <button
          className="danger"
          onClick={() =>
            setState((s) => ({
              chain: {
                ...s.chain,
                nodes: s.chain.nodes.filter((n) => n.id !== node.id),
                edges: s.chain.edges.filter((e) => e.source !== node.id && e.target !== node.id),
              },
              selectedNodeId: null,
            }))
          }
        >
          Delete node
        </button>
      </div>
      <label>
        Name
        <input value={node.data.label} onChange={(e) => set({ label: e.target.value })} />
      </label>

      {isPrompt && (
        <>
          <div className="row">
            <label>
              Model role
              <select value={node.data.role ?? "model_1"} onChange={(e) => set({ role: e.target.value as NodeData["role"] })}>
                <option value="model_1">model_1 (generator)</option>
                <option value="model_2">model_2 (judge / classifier)</option>
              </select>
            </label>
            {node.type === "llm" && (
              <label>
                Operation
                <select value={node.data.op ?? "generate"} onChange={(e) => set({ op: e.target.value })}>
                  <option>generate</option>
                  <option>extract</option>
                  <option>expand</option>
                </select>
              </label>
            )}
          </div>
          <label>
            Prompt <small className="muted">— use {"{{name}}"} to create an input handle</small>
            <textarea
              className="mono"
              rows={8}
              value={node.data.prompt ?? ""}
              onChange={(e) => set({ prompt: e.target.value })}
              onBlur={apply}
            />
          </label>
          <div className="handles">
            <span className="muted">input_handles:</span>
            {live!.handles.map((h) => (
              <code key={h} className={applied.includes(h) ? "chip" : "chip new"}>
                {h}
              </code>
            ))}
            {!live!.handles.length && <span className="warn">no {"{{handles}}"} — the node gets no input</span>}
            {pendingApply && (
              <button className="small" onClick={apply}>
                Apply to ports
              </button>
            )}
            <span className="muted right">chain v{version}</span>
          </div>
          <label>
            For each item of
            <select value={node.data.mapOver ?? ""} onChange={(e) => set({ mapOver: e.target.value })}>
              <option value="">— (one call; lists are joined line by line)</option>
              {applied.map((h) => (
                <option key={h} value={h}>
                  {h} (one call per item)
                </option>
              ))}
            </select>
          </label>
          {node.type === "llm" && (
            <label>
              Split output into a list on <small className="muted">(empty = keep text; \n = lines)</small>
              <input value={node.data.listSeparator ?? ""} onChange={(e) => set({ listSeparator: e.target.value })} />
            </label>
          )}
          {node.type === "classifier" && (
            <label>
              Categories <small className="muted">(comma separated; each gets an output port that passes the input through)</small>
              <input
                defaultValue={csv(node.data.categories)}
                key={node.id + csv(node.data.categories)}
                onBlur={(e) => set({ categories: fromCsv(e.target.value) })}
              />
            </label>
          )}
        </>
      )}

      <ToolConfig node={node} set={set} />

      {isPrompt && <NodeTester node={node} />}
    </div>
  );
}

function ToolConfig({ node, set }: { node: ChainNode; set: (p: Partial<NodeData>) => void }) {
  const d = node.data;
  switch (node.type) {
    case "split":
      return (
        <div className="row">
          <label>
            Split on
            <select value={d.splitMode} onChange={(e) => set({ splitMode: e.target.value as NodeData["splitMode"] })}>
              <option value="lines">lines (strips bullets / numbers)</option>
              <option value="comma">commas</option>
              <option value="separator">custom separator</option>
            </select>
          </label>
          {d.splitMode === "separator" && (
            <label>
              Separator
              <input value={d.separator ?? ""} onChange={(e) => set({ separator: e.target.value })} />
            </label>
          )}
        </div>
      );
    case "filter":
      return (
        <>
          <label>
            Keep items whose label is one of <small className="muted">(comma separated)</small>
            <input defaultValue={csv(d.allowed)} key={node.id} onBlur={(e) => set({ allowed: fromCsv(e.target.value) })} />
          </label>
          <label>
            Fallback text when a single item is rejected <small className="muted">(empty = stop this branch)</small>
            <input value={d.fallback ?? ""} onChange={(e) => set({ fallback: e.target.value })} />
          </label>
        </>
      );
    case "join":
      return (
        <>
          <label>
            Prefix
            <input value={d.prefix ?? ""} onChange={(e) => set({ prefix: e.target.value })} />
          </label>
          <label>
            Item template <small className="muted">({"{{item}}"} or record fields like {"{{title}}"})</small>
            <input value={d.itemTemplate ?? ""} onChange={(e) => set({ itemTemplate: e.target.value })} />
          </label>
          <div className="row">
            <label>
              Separator
              <input value={d.joiner ?? ""} onChange={(e) => set({ joiner: e.target.value })} />
            </label>
            <label>
              Suffix
              <input value={d.suffix ?? ""} onChange={(e) => set({ suffix: e.target.value })} />
            </label>
          </div>
        </>
      );
    case "query":
      return (
        <div className="row">
          <label>
            Query template
            <input value={d.queryTemplate ?? ""} onChange={(e) => set({ queryTemplate: e.target.value })} />
          </label>
          <label>
            Results per query
            <input type="number" min={1} max={10} value={d.maxResults ?? 1} onChange={(e) => set({ maxResults: Number(e.target.value) })} />
          </label>
        </div>
      );
    case "transform": {
      const rules = d.rules ?? [];
      const upd = (i: number, p: Partial<TransformRule>) => set({ rules: rules.map((r, j) => (j === i ? { ...r, ...p } : r)) });
      return (
        <div>
          <div className="muted">Regex replace rules (applied in order, then trimmed)</div>
          {rules.map((r, i) => (
            <div className="row" key={i}>
              <input className="mono" placeholder="find (regex)" value={r.find} onChange={(e) => upd(i, { find: e.target.value })} />
              <input className="mono" placeholder="replace" value={r.replace} onChange={(e) => upd(i, { replace: e.target.value })} />
              <input className="mono flags" placeholder="flags" value={r.flags} onChange={(e) => upd(i, { flags: e.target.value })} />
              <button onClick={() => set({ rules: rules.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          <button className="small" onClick={() => set({ rules: [...rules, { find: "", replace: "", flags: "g" }] })}>
            + rule
          </button>
        </div>
      );
    }
    case "youtube":
      return <p className="hint">Searches YouTube for each query in the incoming youtube_query record. Set YOUTUBE_API_KEY on the server for real results; otherwise it returns search links.</p>;
    case "humanSelect":
      return <p className="hint">When a run reaches this node it pauses and asks you to pick one item.</p>;
    case "input":
      return <p className="hint">Receives the chain input from the Run tab.</p>;
    case "output":
      return <p className="hint">Its value is shown as the chain output.</p>;
    default:
      return null;
  }
}
