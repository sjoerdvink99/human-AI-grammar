// Per-node operations. Model steps go through `hooks.model` (one prompt per operation, built only
// from the node's inputs); tool steps are deterministic code here.
import { fillItemTemplate, fillPrompt, valueToText } from "./handles";
import type { ChainNode, MaybeValue, ModelRole, Rec, Value } from "./types";

export interface ModelHook {
  (req: { role: ModelRole; system?: string; prompt: string }): Promise<string>;
}

export interface Hooks {
  model: ModelHook;
  youtube: (q: string, maxResults: number) => Promise<Rec[]>;
  /** [human select]: resolves with the chosen item */
  humanSelect: (nodeId: string, items: Value[]) => Promise<Value>;
}

export interface StepResult {
  outputs: Record<string, MaybeValue>;
  prompts: string[];
}

// ---------- model steps ----------

/** [model generate|extract|expand]~ */
export async function runLlm(node: ChainNode, inputs: Record<string, MaybeValue>, hooks: Hooks): Promise<StepResult> {
  const prompt = node.data.prompt ?? "";
  const prompts: string[] = [];
  const callOne = async (vals: Record<string, MaybeValue>) => {
    const filled = fillPrompt(prompt, vals);
    prompts.push(filled);
    const out = await hooks.model({ role: node.data.role ?? "model_1", prompt: filled });
    if (!out.trim()) throw new Error("Model returned empty output");
    return out.trim();
  };
  const mapOver = node.data.mapOver;
  if (mapOver && Array.isArray(inputs[mapOver])) {
    const items = inputs[mapOver] as Value[];
    const outs = await pool(items, (it) => callOne({ ...inputs, [mapOver]: it }));
    return { outputs: { out: outs }, prompts };
  }
  const single = await callOne(inputs);
  // Optional: the generative step itself returns a collection (e.g. story_spines*).
  if (node.data.listSeparator) {
    const items = split(single, node.data.listSeparator === "\\n" ? "lines" : "separator", node.data.listSeparator);
    if (!items.length) throw new Error("Model output contained no items");
    return { outputs: { out: items }, prompts };
  }
  return { outputs: { out: single }, prompts };
}

export const CLASSIFIER_SUFFIX = (cats: string[]) =>
  `\n\nAnswer with exactly one of these labels: ${cats.join(", ")}.\nOutput only the label, nothing else.`;

/** Validates a model answer against the fixed category set (label categorical). */
export function matchCategory(answer: string, cats: string[]): string | null {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9_ -]/g, "").trim();
  const a = norm(answer);
  const exact = cats.find((c) => norm(c) === a);
  if (exact) return exact;
  const contained = cats.filter((c) => new RegExp(`\\b${norm(c).replace(/[-_ ]/g, "[-_ ]")}\\b`).test(a));
  return contained.length === 1 ? contained[0] : null;
}

/** One validated classification: retries once, then fails rather than inventing a label. */
export async function classifyOne(
  prompt: string,
  cats: string[],
  role: ModelRole,
  hooks: Hooks,
  prompts: string[],
): Promise<string> {
  if (cats.length < 2) throw new Error("Classifier needs at least two categories");
  const full = prompt + CLASSIFIER_SUFFIX(cats);
  prompts.push(full);
  const first = await hooks.model({ role, prompt: full });
  const m1 = matchCategory(first, cats);
  if (m1) return m1;
  const retry = `${full}\n\nYour previous answer "${first.slice(0, 80)}" was not one of the labels. Reply with one label only.`;
  prompts.push(retry);
  const second = await hooks.model({ role, prompt: retry });
  const m2 = matchCategory(second, cats);
  if (m2) return m2;
  throw new Error(`Model answer "${second.slice(0, 80)}" is not one of: ${cats.join(", ")}`);
}

/** [model assign] -> label categorical; also gates the primary input per category. */
export async function runClassifier(node: ChainNode, inputs: Record<string, MaybeValue>, hooks: Hooks): Promise<StepResult> {
  const cats = node.data.categories ?? [];
  const role = node.data.role ?? "model_1";
  const prompt = node.data.prompt ?? "";
  const prompts: string[] = [];
  const primaryName = node.data.mapOver || (node.data.handles ?? [])[0];
  const primary = primaryName ? inputs[primaryName] : null;
  const outputs: Record<string, MaybeValue> = {};

  if (node.data.mapOver && Array.isArray(primary)) {
    const labels = await pool(primary, (it) =>
      classifyOne(fillPrompt(prompt, { ...inputs, [primaryName!]: it }), cats, role, hooks, prompts),
    );
    outputs.label = labels;
    for (const c of cats) {
      const sel = primary.filter((_, i) => labels[i] === c);
      outputs[`cat:${c}`] = sel.length ? sel : null;
    }
  } else {
    const label = await classifyOne(fillPrompt(prompt, inputs), cats, role, hooks, prompts);
    outputs.label = label;
    for (const c of cats) outputs[`cat:${c}`] = c === label ? (primary ?? label) : null;
  }
  return { outputs, prompts };
}

// ---------- tool steps (deterministic) ----------

/** [tool decompose] text -> items* */
export function split(text: string, mode: ChainNode["data"]["splitMode"] = "lines", separator = "---"): string[] {
  let parts: string[];
  if (mode === "separator") parts = text.split(separator);
  else if (mode === "comma") parts = text.split(/[,;\n]/);
  else parts = text.split(/\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)]|[a-z][.)])\s+/i, ""));
  return parts.map((p) => p.trim()).filter(Boolean);
}

/** [tool select] keep items whose label is allowed; single item falls back when not allowed. */
export function filterItems(items: Value, labels: Value, allowed: string[], fallback?: string): MaybeValue {
  const ok = (l: Value) => allowed.map((a) => a.toLowerCase()).includes(valueToText(l).toLowerCase());
  if (Array.isArray(items)) {
    const ls = Array.isArray(labels) ? labels : items.map(() => labels);
    const kept = items.filter((_, i) => ls[i] !== undefined && ok(ls[i]));
    return kept;
  }
  if (ok(Array.isArray(labels) ? labels[0] : labels)) return items;
  return fallback ? fallback : null;
}

/** [tool compose] items* -> text */
export function joinItems(items: Value, d: ChainNode["data"]): string {
  const list = Array.isArray(items) ? items : [items];
  const body = list.map((it) => fillItemTemplate(d.itemTemplate || "{{item}}", it)).join(unesc(d.joiner ?? "\\n"));
  return `${unesc(d.prefix ?? "")}${body}${unesc(d.suffix ?? "")}`;
}

/** [tool translate] items* -> youtube_query record */
export function toQuery(items: Value, d: ChainNode["data"]): Rec {
  const list = Array.isArray(items) ? items : [items];
  return {
    queries: list.map((it) => fillItemTemplate(d.queryTemplate || "{{item}}", it)),
    maxResults: d.maxResults ?? 1,
  };
}

/** [tool modify] text -> text */
export function transformText(text: string, d: ChainNode["data"]): string {
  let t = text;
  for (const r of d.rules ?? []) {
    if (!r.find) continue;
    t = t.replace(new RegExp(r.find, r.flags.includes("g") ? r.flags : r.flags + "g"), unesc(r.replace));
  }
  return t.trim();
}

function unesc(s: string): string {
  return s.replace(/\\n/g, "\n").replace(/\\t/g, "\t");
}

/** Runs mapped model calls with bounded concurrency, preserving order. */
export async function pool<T, R>(items: T[], fn: (x: T) => Promise<R>, limit = 4): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
