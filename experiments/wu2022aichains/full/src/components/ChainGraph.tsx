// Chain view: node-link diagram of data layers and model steps.
// In editing mode (Process 4) the user adds, removes, and reconnects steps and layers.
import { useState } from "react";
import type { Chain, LayerKind, Op, StepStatus } from "../chain/types";
import { OPS } from "../chain/types";
import { NODE_H, NODE_W, addLayer, addStep, layout, removeLayer, removeStep, setOutput, toggleInput, updateLayer, updateStep } from "../chain/edit";

interface Props {
  chain: Chain;
  status: Record<string, StepStatus>;
  editing: boolean;
  onChange: (c: Chain) => void;
  onFocus: (kind: "layer" | "step", id: string) => void;
}

type Sel = { kind: "layer" | "step"; id: string } | null;

export function ChainGraph({ chain, status, editing, onChange, onFocus }: Props) {
  const [sel, setSel] = useState<Sel>(null);
  const pos = layout(chain);

  const clickLayer = (id: string, e: React.MouseEvent) => {
    if (editing && sel?.kind === "step") {
      // with a step selected: click = toggle as input, shift-click = make it the output
      onChange(e.shiftKey ? setOutput(chain, sel.id, id) : toggleInput(chain, sel.id, id));
      return;
    }
    setSel({ kind: "layer", id });
    if (!editing) onFocus("layer", id);
  };
  const clickStep = (id: string) => {
    setSel(sel?.kind === "step" && sel.id === id ? null : { kind: "step", id });
    if (!editing) onFocus("step", id);
  };

  const edges: { from: { x: number; y: number }; to: { x: number; y: number }; key: string; back: boolean }[] = [];
  for (const s of chain.steps) {
    const sp = pos.steps[s.id];
    for (const i of s.inputs) {
      const lp = pos.layers[i];
      if (lp) edges.push({ from: lp, to: sp, key: `${i}->${s.id}`, back: false });
    }
    const op = pos.layers[s.output];
    if (op) edges.push({ from: sp, to: op, key: `${s.id}->${s.output}`, back: op.x <= sp.x });
  }

  return (
    <div className={`graph ${editing ? "editing" : ""}`}>
      <svg viewBox={`0 0 ${Math.max(pos.width, 300)} ${pos.height + (edges.some((e) => e.back) ? 30 : 0)}`} width="100%" style={{ maxWidth: Math.max(pos.width, 300) }}>
        <defs>
          <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="#8a8fa3" />
          </marker>
        </defs>
        {edges.map(({ from, to, key, back }) => {
          const x1 = from.x + NODE_W, y1 = from.y + NODE_H / 2;
          const x2 = to.x, y2 = to.y + NODE_H / 2;
          const d = back
            ? `M${from.x + NODE_W / 2},${from.y + NODE_H} C${from.x + NODE_W / 2},${pos.height + 20} ${to.x + NODE_W / 2},${pos.height + 20} ${to.x + NODE_W / 2},${to.y + NODE_H + 2}`
            : `M${x1},${y1} C${x1 + 30},${y1} ${x2 - 30},${y2} ${x2 - 2},${y2}`;
          return <path key={key} d={d} className={`edge ${back ? "back" : ""}`} markerEnd="url(#arrow)" />;
        })}
        {chain.layers.map((l) => {
          const p = pos.layers[l.id];
          const isSel = sel?.kind === "layer" && sel.id === l.id;
          const selStep = sel?.kind === "step" ? chain.steps.find((s) => s.id === sel.id) : undefined;
          const linked = selStep && (selStep.inputs.includes(l.id) || selStep.output === l.id);
          return (
            <g key={l.id} transform={`translate(${p.x},${p.y})`} className={`node layer-node role-${l.role} ${isSel ? "sel" : ""} ${linked ? "linked" : ""} ${l.stale ? "stale" : ""}`}
              onClick={(e) => clickLayer(l.id, e)}>
              <rect width={NODE_W} height={NODE_H} rx={4} />
              <text x={10} y={18} className="t1">{l.kind === "list" ? "☰ " : l.kind === "code" ? "{} " : "¶ "}{trunc(l.name, 17)}</text>
              <text x={10} y={34} className="t2">{l.versions.length ? `v${l.current + 1}${l.versions.length > 1 ? ` of ${l.versions.length}` : ""}${l.stale ? " · stale" : ""}` : "empty"}</text>
            </g>
          );
        })}
        {chain.steps.map((s) => {
          const p = pos.steps[s.id];
          const isSel = sel?.kind === "step" && sel.id === s.id;
          const st = status[s.id]?.state ?? "idle";
          return (
            <g key={s.id} transform={`translate(${p.x},${p.y})`} className={`node step-node op-${s.op} st-${st} ${isSel ? "sel" : ""}`} onClick={() => clickStep(s.id)}>
              <rect width={NODE_W} height={NODE_H} rx={22} />
              <text x={NODE_W / 2} y={18} textAnchor="middle" className="t1">{s.op}{s.eachOver ? " ×each" : ""}</text>
              <text x={NODE_W / 2} y={34} textAnchor="middle" className="t2">{trunc(s.name, 22)}</text>
            </g>
          );
        })}
      </svg>
      {editing && <Inspector chain={chain} sel={sel} setSel={setSel} onChange={onChange} />}
    </div>
  );
}

const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function Inspector({ chain, sel, setSel, onChange }: { chain: Chain; sel: Sel; setSel: (s: Sel) => void; onChange: (c: Chain) => void }) {
  const [newOp, setNewOp] = useState<Op>("generate");
  const [newName, setNewName] = useState("");
  const [newOutName, setNewOutName] = useState("");
  const [newOutKind, setNewOutKind] = useState<LayerKind>("text");
  const [layerName, setLayerName] = useState("");
  const [layerKind, setLayerKind] = useState<LayerKind>("text");

  const step = sel?.kind === "step" ? chain.steps.find((s) => s.id === sel.id) : undefined;
  const layer = sel?.kind === "layer" ? chain.layers.find((l) => l.id === sel.id) : undefined;

  return (
    <div className="inspector">
      <p className="hint">Select a step, then click layers in the diagram to toggle them as inputs (shift-click sets the output).</p>
      <div className="insp-row">
        <b>Add step</b>
        <select value={newOp} onChange={(e) => setNewOp(e.target.value as Op)}>{OPS.map((o) => <option key={o}>{o}</option>)}</select>
        <input placeholder="step name" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <input placeholder="output layer name" value={newOutName} onChange={(e) => setNewOutName(e.target.value)} />
        <select value={newOutKind} onChange={(e) => setNewOutKind(e.target.value as LayerKind)}>
          <option value="text">text</option><option value="list">list</option><option value="code">code</option>
        </select>
        <button className="primary" onClick={() => {
          const inputs = layer ? [layer.id] : [];
          const c = addStep(chain, newOp, newName || newOp, inputs, newOutName || `${newName || newOp} output`, newOutKind);
          onChange(c);
          setSel({ kind: "step", id: c.steps[c.steps.length - 1].id });
          setNewName(""); setNewOutName("");
        }}>Add{layer ? ` (reading ${layer.name})` : ""}</button>
      </div>
      <div className="insp-row">
        <b>Add data layer</b>
        <input placeholder="layer name" value={layerName} onChange={(e) => setLayerName(e.target.value)} />
        <select value={layerKind} onChange={(e) => setLayerKind(e.target.value as LayerKind)}>
          <option value="text">text</option><option value="list">list</option><option value="code">code</option>
        </select>
        <button onClick={() => { if (layerName.trim()) { onChange(addLayer(chain, layerName.trim(), layerKind)); setLayerName(""); } }}>Add</button>
      </div>

      {step && (
        <div className="insp-box">
          <div className="insp-row">
            <b>Step</b>
            <input value={step.name} onChange={(e) => onChange(updateStep(chain, step.id, { name: e.target.value }))} />
            <select value={step.op} onChange={(e) => onChange(updateStep(chain, step.id, { op: e.target.value as Op }))}>
              {OPS.map((o) => <option key={o}>{o}</option>)}
            </select>
            <button className="danger" onClick={() => { onChange(removeStep(chain, step.id)); setSel(null); }}>Remove step</button>
          </div>
          <div className="insp-row">
            <b>Inputs</b>
            {chain.layers.map((l) => (
              <label key={l.id}><input type="checkbox" checked={step.inputs.includes(l.id)} onChange={() => onChange(toggleInput(chain, step.id, l.id))} />{l.name}</label>
            ))}
          </div>
          <div className="insp-row">
            <b>Output</b>
            <select value={step.output} onChange={(e) => onChange(setOutput(chain, step.id, e.target.value))}>
              {chain.layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <b>For each item of</b>
            <select value={step.eachOver ?? ""} onChange={(e) => onChange(updateStep(chain, step.id, { eachOver: e.target.value || null }))}>
              <option value="">— (one call)</option>
              {step.inputs.filter((i) => chain.layers.find((l) => l.id === i)?.kind === "list").map((i) => <option key={i} value={i}>{i}</option>)}
            </select>
          </div>
          {step.defaultPrompt && <p className="hint">Prompt follows connections automatically until you edit it.</p>}
        </div>
      )}
      {layer && (
        <div className="insp-box">
          <div className="insp-row">
            <b>Layer</b>
            <input value={layer.name} onChange={(e) => onChange(updateLayer(chain, layer.id, { name: e.target.value }))} />
            <select value={layer.kind} onChange={(e) => onChange(updateLayer(chain, layer.id, { kind: e.target.value as LayerKind }))}>
              <option value="text">text</option><option value="list">list</option><option value="code">code</option>
            </select>
            <button className="danger" onClick={() => { onChange(removeLayer(chain, layer.id)); setSel(null); }}>Remove layer</button>
          </div>
        </div>
      )}
    </div>
  );
}
