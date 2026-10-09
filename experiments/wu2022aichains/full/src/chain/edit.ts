// Process 4 — Edit chain structure: add, remove, reconnect steps and data layers.
// After each change the step defaults (prompt template, output kind, mapping) follow the new connections.
import type { Chain, Layer, LayerKind, Op, Step } from "./types";
import { layer } from "./presets";
import { isInPlace } from "./engine";

const OP_VERB: Record<Op, string> = {
  extract: "Extract the {out} from the input below.",
  generate: "Generate {out} based on the input below.",
  compose: "Compose the inputs below into one {out}.",
  translate: "Translate the input below into {out}.",
  evaluate: "Evaluate the input below and write {out}: point out problems and how to fix them.",
  modify: "Rewrite the input below to produce an improved {out}.",
  expand: "Expand the input below into a fuller {out}.",
  assign: "Assign a category ({out}) to the input below.",
};

export function defaultPrompt(chain: Chain, s: Pick<Step, "op" | "inputs" | "output">): string {
  const out = chain.layers.find((l) => l.id === s.output);
  const outName = out ? out.name.toLowerCase() : "output";
  const parts = s.inputs.map((id) => {
    const l = chain.layers.find((x) => x.id === id);
    return `${l ? l.name : id}:\n{{${id}}}`;
  });
  return `${OP_VERB[s.op].replace("{out}", outName)}\n\n${parts.join("\n\n")}`.trim();
}

function outputKindFor(chain: Chain, s: Step): Step["outputKind"] {
  const out = chain.layers.find((l) => l.id === s.output);
  if (!out) return "text";
  if (s.subsetOf && s.inputs.includes(s.subsetOf) && out.kind === "list") return "subset";
  if (out.kind === "code") return "json";
  if (out.kind === "list") return s.eachOver ? "text" : "list";
  return "text";
}

/** Re-derive a step's defaults after its connections change. */
export function refreshStep(chain: Chain, s: Step): Step {
  const next: Step = { ...s };
  if (next.eachOver && !next.inputs.includes(next.eachOver)) next.eachOver = null;
  if (next.subsetOf && !next.inputs.includes(next.subsetOf)) next.subsetOf = null;
  const outKind = chain.layers.find((l) => l.id === next.output)?.kind;
  if (outKind !== "list") next.eachOver = null; // mapping always yields a list
  next.outputKind = outputKindFor(chain, next);
  if (next.defaultPrompt) {
    const p = defaultPrompt(chain, next);
    next.prompts = [...next.prompts.slice(0, -1), p];
  } else {
    // keep the human-written prompt, but make sure every connected input is referenced
    const cur = next.prompts[next.prompts.length - 1];
    const missing = next.inputs.filter((id) => !cur.includes(`{{${id}}}`));
    if (missing.length) next.prompts = [...next.prompts, `${cur}\n\n${missing.map((id) => `{{${id}}}`).join("\n\n")}`];
  }
  return next;
}

const uid = (base: string, taken: string[]) => {
  let i = 1;
  let id = base;
  while (taken.includes(id)) id = `${base}_${++i}`;
  return id;
};

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "layer";

export function addLayer(chain: Chain, name: string, kind: LayerKind): Chain {
  const id = uid(slug(name), chain.layers.map((l) => l.id));
  return { ...chain, layers: [...chain.layers, layer(id, name, kind)] };
}

export function addStep(chain: Chain, op: Op, name: string, inputs: string[], outputName: string, outputKind: LayerKind): Chain {
  let c = chain;
  const outId = uid(slug(outputName), c.layers.map((l) => l.id));
  c = { ...c, layers: [...c.layers, layer(outId, outputName, outputKind)] };
  const id = uid(slug(name || op), c.steps.map((s) => s.id));
  const base: Step = { id, name: name || op, op, inputs, output: outId, prompts: [""], defaultPrompt: true, outputKind: "text" };
  return { ...c, steps: [...c.steps, refreshStep(c, base)] };
}

export function removeStep(chain: Chain, stepId: string): Chain {
  return { ...chain, steps: chain.steps.filter((s) => s.id !== stepId) };
}

/** Removing a layer disconnects it from consumers; steps that produced it are removed with it. */
export function removeLayer(chain: Chain, layerId: string): Chain {
  const layers = chain.layers.filter((l) => l.id !== layerId);
  const c = { ...chain, layers };
  const steps = chain.steps
    .filter((s) => s.output !== layerId)
    .map((s) => (s.inputs.includes(layerId) ? refreshStep(c, { ...s, inputs: s.inputs.filter((i) => i !== layerId) }) : s));
  return { ...c, steps };
}

export function toggleInput(chain: Chain, stepId: string, layerId: string): Chain {
  return {
    ...chain,
    steps: chain.steps.map((s) => {
      if (s.id !== stepId) return s;
      const inputs = s.inputs.includes(layerId) ? s.inputs.filter((i) => i !== layerId) : [...s.inputs, layerId];
      return refreshStep(chain, { ...s, inputs });
    }),
  };
}

export function setOutput(chain: Chain, stepId: string, layerId: string): Chain {
  return { ...chain, steps: chain.steps.map((s) => (s.id === stepId ? refreshStep(chain, { ...s, output: layerId }) : s)) };
}

export function updateStep(chain: Chain, stepId: string, patch: Partial<Step>): Chain {
  return { ...chain, steps: chain.steps.map((s) => (s.id === stepId ? refreshStep(chain, { ...s, ...patch }) : s)) };
}

export function updateLayer(chain: Chain, layerId: string, patch: Partial<Pick<Layer, "name" | "kind">>): Chain {
  const c = { ...chain, layers: chain.layers.map((l) => (l.id === layerId ? { ...l, ...patch } : l)) };
  return { ...c, steps: c.steps.map((s) => (s.output === layerId || s.inputs.includes(layerId) ? refreshStep(c, s) : s)) };
}

// ---------- layout ----------
export interface NodePos { x: number; y: number }
export const NODE_W = 150;
export const NODE_H = 44;
const COL_W = 190;
const ROW_H = 74;

/** Columns by depth: source layers at 0, a step one right of its deepest input, its output one right of the step. */
export function layout(chain: Chain): { layers: Record<string, NodePos>; steps: Record<string, NodePos>; width: number; height: number } {
  const depthL: Record<string, number> = {};
  const depthS: Record<string, number> = {};
  const produced = new Set(chain.steps.filter((s) => !isInPlace(s)).map((s) => s.output));
  for (const l of chain.layers) if (!produced.has(l.id)) depthL[l.id] = 0;
  for (let iter = 0; iter < chain.steps.length + 2; iter++) {
    for (const s of chain.steps) {
      const d = Math.max(0, ...s.inputs.map((i) => (depthL[i] ?? 0) + 1));
      depthS[s.id] = d;
      if (!isInPlace(s)) depthL[s.output] = Math.max(depthL[s.output] ?? 0, d + 1);
    }
  }
  for (const l of chain.layers) depthL[l.id] ??= 0;
  const cols: Record<number, { kind: "l" | "s"; id: string }[]> = {};
  for (const l of chain.layers) (cols[depthL[l.id]] ||= []).push({ kind: "l", id: l.id });
  for (const s of chain.steps) (cols[depthS[s.id]] ||= []).push({ kind: "s", id: s.id });
  const layers: Record<string, NodePos> = {};
  const steps: Record<string, NodePos> = {};
  let maxRows = 1;
  let maxCol = 0;
  for (const [c, items] of Object.entries(cols)) {
    maxRows = Math.max(maxRows, items.length);
    maxCol = Math.max(maxCol, Number(c));
    items.forEach((it, r) => {
      const pos = { x: 16 + Number(c) * COL_W, y: 16 + r * ROW_H };
      if (it.kind === "l") layers[it.id] = pos; else steps[it.id] = pos;
    });
  }
  return { layers, steps, width: 32 + maxCol * COL_W + NODE_W, height: 32 + maxRows * ROW_H };
}
