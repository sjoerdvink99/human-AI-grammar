// Model operations of the design. Each chain step is one independently prompted model call
// (or one call per item when the step maps over a list), built only from the step's input layers.
import { callModel } from "./model.js";

export type Op =
  | "extract" | "generate" | "compose" | "translate" | "evaluate" | "modify" | "expand" | "assign";
export type OutputKind = "text" | "list" | "json" | "subset" | "label";
export type LayerValue = string | string[];

export interface StepRequest {
  op: Op;
  prompt: string; // template with {{layer_id}} placeholders
  inputs: Record<string, LayerValue>;
  outputKind: OutputKind;
  eachOver?: string | null; // map the prompt over each item of this list input
  subsetOf?: string | null; // for outputKind "subset": the list input to select from
  labels?: string[]; // for outputKind "label"
}

const OP_GUIDE: Record<Op, string> = {
  extract: "You extract information that is present in the input. Do not invent anything.",
  generate: "You generate new content following the instruction.",
  compose: "You combine the given pieces into one coherent piece of writing.",
  translate: "You convert content from one form or language into another, preserving meaning.",
  evaluate: "You judge the input carefully against the given criteria and explain your verdict.",
  modify: "You rewrite the given artifact to address the given feedback, changing only what is needed.",
  expand: "You expand abbreviated or shorthand text into full possible readings.",
  assign: "You assign exactly one category label to the input.",
};

const FORMAT: Record<OutputKind, string> = {
  text: "Reply with only the requested text. No preamble, no quotes, no markdown headings.",
  list: 'Reply with only a JSON array of strings, e.g. ["first", "second"]. No other text.',
  json: "Reply with only the JSON object. No markdown fences, no commentary.",
  subset: "Reply with only a JSON array of the 1-based numbers of the selected items, e.g. [1, 3]. No other text.",
  label: "Reply with only the label, exactly as written in the allowed set.",
};

export function renderValue(v: LayerValue | undefined): string {
  if (v === undefined) return "";
  if (Array.isArray(v)) return v.map((x, i) => `${i + 1}. ${x}`).join("\n");
  return v;
}

export function fillTemplate(template: string, values: Record<string, LayerValue>): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) => renderValue(values[k]));
}

function stripFences(s: string): string {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  return (m ? m[1] : s).trim();
}

export function parseList(raw: string): string[] {
  const s = stripFences(raw);
  const start = s.indexOf("[");
  const end = s.lastIndexOf("]");
  if (start >= 0 && end > start) {
    try {
      const arr = JSON.parse(s.slice(start, end + 1));
      if (Array.isArray(arr)) return arr.map((x) => String(typeof x === "object" ? JSON.stringify(x) : x).trim()).filter(Boolean);
    } catch { /* fall through */ }
  }
  // fallback: one item per non-empty line, stripping bullets/numbers
  const lines = s.split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  if (!lines.length) throw new Error("Model returned an empty list");
  return lines;
}

export function parseJsonObject(raw: string): string {
  const s = stripFences(raw);
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model output contains no JSON object");
  const obj = JSON.parse(s.slice(start, end + 1));
  return JSON.stringify(obj, null, 2);
}

export function parseSubset(raw: string, from: string[]): string[] {
  const s = stripFences(raw);
  const nums = (s.match(/\d+/g) || []).map(Number).filter((n) => n >= 1 && n <= from.length);
  // Enforced: the result is always a subset of the given items, never invented text.
  return [...new Set(nums)].sort((a, b) => a - b).map((n) => from[n - 1]);
}

export function parseLabel(raw: string, labels: string[]): string {
  const low = raw.toLowerCase();
  const hit = labels.find((l) => low.trim() === l.toLowerCase()) || labels.find((l) => low.includes(l.toLowerCase()));
  if (!hit) throw new Error(`Model label "${raw.slice(0, 60)}" is not one of ${labels.join(", ")}`);
  return hit;
}

async function callOnce(op: Op, prompt: string, kind: OutputKind, req: StepRequest): Promise<LayerValue> {
  let extra = "";
  if (kind === "label" && req.labels) extra = `\nAllowed labels: ${req.labels.join(", ")}`;
  const full = `${prompt.trim()}\n\n${FORMAT[kind]}${extra}`;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await callModel(full, { system: OP_GUIDE[op] });
    try {
      switch (kind) {
        case "text": if (!raw.trim()) throw new Error("Empty output"); return raw.trim();
        case "list": return parseList(raw);
        case "json": return parseJsonObject(raw);
        case "subset": {
          const from = req.subsetOf ? req.inputs[req.subsetOf] : undefined;
          if (!Array.isArray(from)) throw new Error(`subsetOf layer "${req.subsetOf}" is not a list`);
          return parseSubset(raw, from);
        }
        case "label": return parseLabel(raw, req.labels || []);
      }
    } catch (e) {
      lastErr = e; // validation failed → retry once
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Invalid model output");
}

export async function runStep(req: StepRequest): Promise<LayerValue> {
  if (!req.eachOver) return callOnce(req.op, fillTemplate(req.prompt, req.inputs), req.outputKind, req);

  const items = req.inputs[req.eachOver];
  if (!Array.isArray(items)) throw new Error(`"${req.eachOver}" is not a list layer`);
  const results = await Promise.all(
    items.map((item, i) => {
      // Within each call, the mapped layer is the single item; other list layers are aligned by index.
      const values: Record<string, LayerValue> = {};
      for (const [k, v] of Object.entries(req.inputs)) {
        values[k] = k === req.eachOver ? item : Array.isArray(v) && v.length === items.length ? v[i] : v;
      }
      const itemKind: OutputKind = req.outputKind === "list" ? "list" : "text";
      return callOnce(req.op, fillTemplate(req.prompt, values), itemKind, req);
    }),
  );
  return results.flat();
}
