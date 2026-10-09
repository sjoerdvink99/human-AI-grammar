import type { Process, Transform } from "./types";

export const archetypeKeys = ["autonomous", "delegate", "analyse", "proactive", "cocreate", "curate", "manual"] as const;

export type ArchetypeKey = (typeof archetypeKeys)[number];

export type Turn = "human" | "model";

export interface Archetype {
  label: string;
  summary: string;
  rule: string;
}

export const archetypes: Record<ArchetypeKey, Archetype> = {
  autonomous: {
    label: "Autonomous pipeline",
    summary: "Models and tools carry the process without a human step.",
    rule: "no human turn",
  },
  delegate: {
    label: "Prompt & generate",
    summary: "A human specifies and a model generates; the process ends on the model's output.",
    rule: "human → model, with a generative step",
  },
  analyse: {
    label: "Prompt & analyse",
    summary: "A human asks and a model extracts, labels or matches without generating new content.",
    rule: "human → model, without a generative step",
  },
  proactive: {
    label: "AI suggests",
    summary: "A model acts first and a human responds to what it offers.",
    rule: "model → human, model → human → model",
  },
  cocreate: {
    label: "Iterative co-creation",
    summary: "Human and model hand the work back and forth more than once.",
    rule: "four or more alternating turns",
  },
  curate: {
    label: "Generate & curate",
    summary: "A human prompts a model, then selects, edits or judges what it produced.",
    rule: "human → model → human",
  },
  manual: {
    label: "Direct manipulation",
    summary: "A human works through tools; no model takes part.",
    rule: "no model turn",
  },
};

export const archetypePalette: Record<ArchetypeKey, string> = {
  autonomous: "#0f2f5e",
  delegate: "#2365bf",
  analyse: "#5f9fea",
  proactive: "#b0d1f5",
  cocreate: "#f2ad86",
  curate: "#d0602c",
  manual: "#82300d",
};

export type ArchetypeCounts = Record<ArchetypeKey, number>;

export function turns(transforms: Transform[]): Turn[] {
  return transforms.reduce<Turn[]>((sequence, { actor }) => {
    if (actor === "tool" || sequence.at(-1) === actor) return sequence;
    return [...sequence, actor];
  }, []);
}

export function classify(process: Process): ArchetypeKey {
  const sequence = turns(process.transforms);
  const human = sequence.includes("human");
  const model = sequence.includes("model");
  if (!model) return human ? "manual" : "autonomous";
  if (!human) return "autonomous";
  if (sequence.length >= 4) return "cocreate";
  if (sequence[0] === "model") return "proactive";
  if (sequence.length === 3) return "curate";
  return process.transforms.some((transform) => transform.actor === "model" && transform.generative) ? "delegate" : "analyse";
}

export function emptyArchetypeCounts(): ArchetypeCounts {
  return Object.fromEntries(archetypeKeys.map((key) => [key, 0])) as ArchetypeCounts;
}

export function countArchetypes(processes: Process[]): ArchetypeCounts {
  const counts = emptyArchetypeCounts();
  for (const process of processes) counts[classify(process)] += 1;
  return counts;
}
