import { Handle, Position, type NodeProps } from "@xyflow/react";
import { inputPorts, outputPorts } from "../engine/handles";
import type { ChainNode, NodeKind } from "../engine/types";
import { useStore } from "../state/store";
import { preview } from "./ValueView";

export const KIND_META: Record<NodeKind, { title: string; actor: string; color: string }> = {
  input: { title: "Input", actor: "chain input", color: "#64748b" },
  llm: { title: "LLM", actor: "model", color: "#7c3aed" },
  classifier: { title: "Classifier", actor: "model assign", color: "#db2777" },
  split: { title: "Split", actor: "tool decompose", color: "#0891b2" },
  filter: { title: "Filter", actor: "tool select", color: "#0891b2" },
  join: { title: "Join", actor: "tool compose", color: "#0891b2" },
  query: { title: "Query", actor: "tool translate", color: "#0891b2" },
  youtube: { title: "YouTube", actor: "tool execute", color: "#dc2626" },
  transform: { title: "Transform", actor: "tool modify", color: "#0891b2" },
  humanSelect: { title: "Human select", actor: "human select", color: "#ea580c" },
  output: { title: "Output", actor: "chain output", color: "#64748b" },
};

const ROW = 22;
const TOP = 46;

export function ChainNodeView({ id, type, data, selected }: NodeProps) {
  const node = { id, type: type as NodeKind, data, position: { x: 0, y: 0 } } as ChainNode;
  const step = useStore((s) => s.runs.find((r) => r.id === s.activeRunId)?.trace.steps[id]);
  const meta = KIND_META[node.type];
  const ins = inputPorts(node);
  const outs = outputPorts(node);
  const rows = Math.max(ins.length, outs.length);
  const mainOut = step?.outputs.out ?? step?.outputs.label;

  return (
    <div className={`cnode ${selected ? "sel" : ""} st-${step?.status ?? "none"}`} style={{ borderColor: meta.color }}>
      <div className="cnode-head" style={{ background: meta.color }}>
        <span>{meta.title}</span>
        <span className="cnode-actor">
          {node.type === "llm" || node.type === "classifier"
            ? `${node.data.role ?? "model_1"} ${node.data.op ?? ""}`
            : meta.actor}
        </span>
      </div>
      <div className="cnode-label">{node.data.label}</div>
      <div className="cnode-ports" style={{ height: rows * ROW }}>
        {ins.map((h, i) => (
          <div key={h} className="port-label in" style={{ top: i * ROW }}>
            {h}
          </div>
        ))}
        {outs.map((h, i) => (
          <div key={h} className="port-label out" style={{ top: i * ROW }}>
            {h.replace(/^cat:/, "▸ ")}
          </div>
        ))}
      </div>
      {ins.map((h, i) => (
        <Handle key={h} id={h} type="target" position={Position.Left} style={{ top: TOP + i * ROW + 11 }} />
      ))}
      {outs.map((h, i) => (
        <Handle key={h} id={h} type="source" position={Position.Right} style={{ top: TOP + i * ROW + 11 }} />
      ))}
      {node.data.prompt && <div className="cnode-prompt">{preview(node.data.prompt, 70)}</div>}
      {step && (
        <div className="cnode-step">
          <span className={`badge st-${step.status}`}>
            {step.status}
            {step.edited ? " · edited" : ""}
            {step.carried && !step.edited ? " · carried" : ""}
          </span>
          {step.status === "done" && <div className="cnode-out">{preview(mainOut, 80)}</div>}
          {step.status === "error" && <div className="cnode-err">{step.error}</div>}
        </div>
      )}
    </div>
  );
}
