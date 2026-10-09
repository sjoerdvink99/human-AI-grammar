// Chain execution: order steps, build each step's request from its input layers only,
// and write results as new versions of the output layer.
import type { Chain, Layer, Step, Value } from "./types";
import { currentValue, isEmpty } from "./types";

/** A step whose output is also one of its inputs rewrites that layer in place (x_1 → x_2). */
export const isInPlace = (s: Step) => s.inputs.includes(s.output);

/** Topological order of steps. Edges out of in-place steps are ignored so they run last; any cycle falls back to array order. */
export function stepOrder(chain: Chain): Step[] {
  const producers = new Map<string, Step[]>();
  for (const s of chain.steps) {
    if (isInPlace(s)) continue;
    producers.set(s.output, [...(producers.get(s.output) || []), s]);
  }
  const deps = new Map<string, Set<string>>();
  for (const s of chain.steps) {
    const d = new Set<string>();
    for (const i of s.inputs) for (const p of producers.get(i) || []) if (p.id !== s.id) d.add(p.id);
    deps.set(s.id, d);
  }
  const done = new Set<string>();
  const out: Step[] = [];
  let progressed = true;
  while (out.length < chain.steps.length && progressed) {
    progressed = false;
    for (const s of chain.steps) {
      if (done.has(s.id)) continue;
      if ([...deps.get(s.id)!].every((d) => done.has(d))) {
        out.push(s); done.add(s.id); progressed = true;
      }
    }
  }
  for (const s of chain.steps) if (!done.has(s.id)) out.push(s);
  return out;
}

/** Steps downstream of a layer (consumers, transitively), in execution order. */
export function downstreamOfLayer(chain: Chain, layerId: string): Step[] {
  const reached = new Set<string>();
  const layers = [layerId];
  const seen = new Set<string>(layers);
  while (layers.length) {
    const l = layers.shift()!;
    for (const s of chain.steps) {
      if (s.inputs.includes(l) && !reached.has(s.id)) {
        reached.add(s.id);
        if (!seen.has(s.output) && !isInPlace(s)) { seen.add(s.output); layers.push(s.output); }
      }
    }
  }
  return stepOrder(chain).filter((s) => reached.has(s.id));
}

/** The step itself plus everything downstream of its output. */
export function fromStep(chain: Chain, stepId: string): Step[] {
  const s = chain.steps.find((x) => x.id === stepId);
  if (!s) return [];
  if (isInPlace(s)) return [s];
  return [s, ...downstreamOfLayer(chain, s.output).filter((x) => x.id !== s.id)];
}

export const getLayer = (chain: Chain, id: string): Layer | undefined => chain.layers.find((l) => l.id === id);

export interface StepRequestBody {
  op: Step["op"];
  prompt: string;
  inputs: Record<string, Value>;
  outputKind: Step["outputKind"];
  eachOver?: string | null;
  subsetOf?: string | null;
  labels?: string[];
}

/** Build the model request for a step from the representations in its preceding state (its input layers). */
export function buildRequest(chain: Chain, step: Step): StepRequestBody {
  const inputs: Record<string, Value> = {};
  for (const id of step.inputs) {
    const l = getLayer(chain, id);
    const v = currentValue(l);
    if (!l) throw new Error(`Step "${step.name}" reads missing layer "${id}"`);
    if (isEmpty(v)) throw new Error(`Input "${l.name}" of step "${step.name}" is empty — run or fill it first`);
    inputs[id] = v!;
  }
  const prompt = step.prompts[step.prompts.length - 1];
  return {
    op: step.op, prompt, inputs, outputKind: step.outputKind,
    eachOver: step.eachOver && step.inputs.includes(step.eachOver) ? step.eachOver : null,
    subsetOf: step.subsetOf, labels: step.labels,
  };
}

/** Append a new version to a layer and make it current; mark consumers' outputs stale. */
export function writeLayer(chain: Chain, layerId: string, value: Value, source: "human" | "model", promptVersion?: number): Chain {
  const affected = new Set(downstreamOfLayer(chain, layerId).map((s) => s.output));
  affected.delete(layerId);
  return {
    ...chain,
    layers: chain.layers.map((l) => {
      if (l.id === layerId) {
        const versions = [...l.versions, { value, source, promptVersion, at: Date.now() }];
        return { ...l, versions, current: versions.length - 1, stale: false };
      }
      if (affected.has(l.id) && l.versions.length) return { ...l, stale: true };
      return l;
    }),
  };
}

/** Switch which version of a layer is current (revert/compare). */
export function selectVersion(chain: Chain, layerId: string, idx: number): Chain {
  return { ...chain, layers: chain.layers.map((l) => (l.id === layerId ? { ...l, current: idx } : l)) };
}

/** Human modify of a step instruction: a new prompt version (e.g. ideation_prompt_1 → ideation_prompt_2). */
export function writePrompt(chain: Chain, stepId: string, prompt: string): Chain {
  return {
    ...chain,
    steps: chain.steps.map((s) => (s.id === stepId ? { ...s, prompts: [...s.prompts, prompt], defaultPrompt: false } : s)),
    layers: chain.layers.map((l) => {
      const s = chain.steps.find((x) => x.id === stepId);
      return s && l.id === s.output && l.versions.length ? { ...l, stale: true } : l;
    }),
  };
}

export async function callStep(body: StepRequestBody, signal?: AbortSignal): Promise<{ output: Value; ms: number }> {
  const res = await fetch("/api/step", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal,
  });
  const json = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json;
}

/** Convert model output to the shape of the output layer. */
export function coerce(layer: Layer, v: Value): Value {
  if (layer.kind === "list") return Array.isArray(v) ? v : [v];
  return Array.isArray(v) ? v.join("\n") : v;
}
