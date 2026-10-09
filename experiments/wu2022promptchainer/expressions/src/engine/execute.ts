// [tool_1 execute] — deterministic chain execution (P4) and downstream re-execution (P5).
import { inputPorts } from "./handles";
import {
  filterItems,
  joinItems,
  runClassifier,
  runLlm,
  split,
  toQuery,
  transformText,
  type Hooks,
  type StepResult,
} from "./steps";
import type { Chain, ChainNode, MaybeValue, NodeStep, Rec, Trace, Value } from "./types";

export function topoOrder(chain: Chain): string[] {
  const indeg = new Map(chain.nodes.map((n) => [n.id, 0]));
  for (const e of chain.edges) if (indeg.has(e.target)) indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1);
  // stable: sort ready nodes by x position, then y
  const pos = new Map(chain.nodes.map((n) => [n.id, n.position]));
  const ready = [...indeg].filter(([, d]) => d === 0).map(([id]) => id);
  const order: string[] = [];
  const sortReady = () =>
    ready.sort((a, b) => pos.get(a)!.x - pos.get(b)!.x || pos.get(a)!.y - pos.get(b)!.y);
  while (ready.length) {
    sortReady();
    const id = ready.shift()!;
    order.push(id);
    for (const e of chain.edges.filter((e) => e.source === id)) {
      const d = (indeg.get(e.target) ?? 0) - 1;
      indeg.set(e.target, d);
      if (d === 0) ready.push(e.target);
    }
  }
  if (order.length !== chain.nodes.length) throw new Error("The chain has a cycle; chains must be acyclic.");
  return order;
}

export function descendants(chain: Chain, nodeId: string): Set<string> {
  const out = new Set<string>();
  const stack = [nodeId];
  while (stack.length) {
    const id = stack.pop()!;
    for (const e of chain.edges) if (e.source === id && !out.has(e.target)) {
      out.add(e.target);
      stack.push(e.target);
    }
  }
  return out;
}

async function runNode(node: ChainNode, inputs: Record<string, MaybeValue>, chainInput: string, hooks: Hooks): Promise<StepResult> {
  const d = node.data;
  const v = (k: string) => inputs[k] as Value;
  const text = (k: string) => {
    const x = v(k);
    if (typeof x !== "string") throw new Error(`Input "${k}" must be text, got a ${Array.isArray(x) ? "list" : "record"}`);
    return x;
  };
  const done = (out: MaybeValue): StepResult => ({ outputs: { out }, prompts: [] });
  switch (node.type) {
    case "input":
      return done(chainInput);
    case "llm":
      return runLlm(node, inputs, hooks);
    case "classifier":
      return runClassifier(node, inputs, hooks);
    case "split":
      return done(split(text("text"), d.splitMode, d.separator));
    case "filter":
      return done(filterItems(v("items"), v("labels"), d.allowed ?? [], d.fallback));
    case "join":
      return done(joinItems(v("items"), d));
    case "query":
      return done(toQuery(v("items"), d));
    case "youtube": {
      const q = v("query") as Rec;
      const queries = Array.isArray(q?.queries) ? (q.queries as string[]) : [String(q)];
      const results: Rec[] = [];
      for (const qq of queries) results.push(...(await hooks.youtube(qq, Number(q.maxResults) || 1)));
      return done(results as Value);
    }
    case "transform":
      return done(transformText(text("text"), d));
    case "humanSelect": {
      const items = v("items");
      const list = Array.isArray(items) ? items : [items];
      if (!list.length) throw new Error("Nothing to choose from");
      return done(await hooks.humanSelect(node.id, list));
    }
    case "output":
      return done(inputs.value ?? null);
  }
}

export interface ExecOptions {
  chainInput: string;
  hooks: Hooks;
  onStep: (step: NodeStep) => void;
  /** P5: steps to reuse (not recomputed); everything else is executed. */
  seed?: Record<string, NodeStep>;
  /** P5: only these nodes are executed; others must come from seed. */
  only?: Set<string>;
}

export async function executeChain(chain: Chain, opts: ExecOptions): Promise<Trace> {
  const order = topoOrder(chain);
  const trace: Trace = { steps: {}, order };
  const byId = new Map(chain.nodes.map((n) => [n.id, n]));

  for (const id of order) {
    const node = byId.get(id)!;
    if (opts.only && !opts.only.has(id)) {
      const seeded = opts.seed?.[id];
      if (seeded) trace.steps[id] = { ...seeded, carried: true };
      continue;
    }
    const inputs: Record<string, MaybeValue> = {};
    const missing: string[] = [];
    for (const port of inputPorts(node)) {
      const edge = chain.edges.find((e) => e.target === id && e.targetHandle === port);
      if (!edge) {
        missing.push(port);
        continue;
      }
      const src = trace.steps[edge.source];
      inputs[port] = src ? (src.outputs[edge.sourceHandle] ?? null) : null;
    }
    const base: NodeStep = { nodeId: id, label: node.data.label, kind: node.type, inputs, outputs: {}, status: "running" };
    if (missing.length) {
      trace.steps[id] = { ...base, status: "error", error: `Unconnected input: ${missing.join(", ")}` };
      opts.onStep(trace.steps[id]);
      continue;
    }
    if (Object.values(inputs).some((x) => x === null)) {
      trace.steps[id] = { ...base, status: "skipped", outputs: {} };
      opts.onStep(trace.steps[id]);
      continue;
    }
    opts.onStep(node.type === "humanSelect" ? { ...base, status: "waiting" } : base);
    const t0 = performance.now();
    try {
      const r = await runNode(node, inputs, opts.chainInput, opts.hooks);
      trace.steps[id] = { ...base, status: "done", outputs: r.outputs, prompts: r.prompts, ms: Math.round(performance.now() - t0) };
    } catch (e) {
      trace.steps[id] = { ...base, status: "error", error: (e as Error).message, ms: Math.round(performance.now() - t0) };
    }
    opts.onStep(trace.steps[id]);
  }
  return trace;
}

/** P5: human-modified intermediate_output_2 at `nodeId` -> re-execute only downstream nodes. */
export function runDownstream(
  chain: Chain,
  parent: Trace,
  nodeId: string,
  editedOutputs: Record<string, MaybeValue>,
  opts: Omit<ExecOptions, "seed" | "only">,
): Promise<Trace> {
  const seed: Record<string, NodeStep> = { ...parent.steps };
  seed[nodeId] = { ...parent.steps[nodeId], outputs: editedOutputs, edited: true, status: "done" };
  return executeChain(chain, { ...opts, seed, only: descendants(chain, nodeId) });
}

export function chainOutputOf(chain: Chain, trace: Trace): Record<string, MaybeValue> {
  const out: Record<string, MaybeValue> = {};
  for (const n of chain.nodes.filter((n) => n.type === "output")) {
    out[n.data.label || n.id] = trace.steps[n.id]?.outputs.out ?? null;
  }
  return out;
}
