// review_chain and every other chain in the design: a graph of data layers and model steps.

export type Op =
  | "extract" | "generate" | "compose" | "translate" | "evaluate" | "modify" | "expand" | "assign";
export const OPS: Op[] = ["extract", "generate", "compose", "translate", "evaluate", "modify", "expand", "assign"];

export type LayerKind = "text" | "list" | "code";
export type Role = "instruction" | "artifact" | "evaluation" | "label";
export type Value = string | string[];
export type OutputKind = "text" | "list" | "json" | "subset" | "label";

/** One version of a data layer (x_1, x_2, …). Earlier versions are kept for comparison. */
export interface LayerVersion {
  value: Value;
  source: "preset" | "human" | "model";
  /** For model outputs: the step-prompt version that produced it. */
  promptVersion?: number;
  at: number;
}

/** A data layer: a node in the chain holding text, a list of text, or code. */
export interface Layer {
  id: string; // identifier from the design, without version, e.g. "suggestions"
  name: string;
  kind: LayerKind;
  role: Role;
  versions: LayerVersion[];
  /** index into versions of the version currently used downstream */
  current: number;
  stale?: boolean;
}

/** A model operation: a node in the chain with its own prompt. */
export interface Step {
  id: string;
  name: string;
  op: Op;
  inputs: string[]; // layer ids
  output: string; // layer id
  /** prompt versions (ideation_prompt_1, ideation_prompt_2, …); last is current */
  prompts: string[];
  /** prompt was auto-generated from connections and not edited by a human */
  defaultPrompt?: boolean;
  outputKind: OutputKind;
  eachOver?: string | null;
  subsetOf?: string | null;
  labels?: string[];
}

export interface Chain {
  id: string;
  title: string;
  description: string;
  layers: Layer[];
  steps: Step[];
  /** which panel to show for the results, if any */
  resultView?: "flashcards" | "metaphors" | "vega";
}

export type StepStatus = { state: "idle" | "running" | "done" | "error"; error?: string; ms?: number };

export const currentValue = (l: Layer | undefined): Value | undefined =>
  l && l.versions.length ? l.versions[l.current]?.value : undefined;

export const isEmpty = (v: Value | undefined) =>
  v === undefined || (Array.isArray(v) ? v.length === 0 : v.trim() === "");
