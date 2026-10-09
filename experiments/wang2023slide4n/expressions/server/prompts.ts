// One prompt per model operation. Each is built only from the representations in the preceding state.
import { callModel } from "./model.js";
import type { Bullet, CellRelevance, CodeGroup, SelectedCode, SelectedOutput, SlideSettings } from "../src/types.js";

const MAX_CODE_CHARS = 6000;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "\n# …(truncated)" : s);
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

const AUDIENCE: Record<SlideSettings["audience"], string> = {
  technical: "data scientists who know the libraries",
  general: "a general audience without programming background",
  executive: "decision makers who care about outcomes, not implementation",
};

const TITLE_SCHEMA = {
  type: "object",
  properties: { title: { type: "string", description: "Slide title, 2-8 words, no trailing period" } },
  required: ["title"],
};

export function validateTitle(t: unknown): string {
  if (typeof t !== "string") throw new Error("title is not a string");
  const clean = t.replace(/[\r\n]+/g, " ").replace(/^["'\s]+|["'.\s]+$/g, "").trim();
  if (!clean) throw new Error("empty title");
  return words(clean).slice(0, 10).join(" ");
}

/** model_1 generate: a structure-aware title. Sees the code plus the dependency graph between the cells. */
export async function generateGnnTitle(input: { code: SelectedCode[]; relevance: CellRelevance; settings: SlideSettings }) {
  const ids = new Set(input.code.map((c) => c.cellId));
  const idx = new Map(input.code.map((c, i) => [c.cellId, i + 1]));
  const edges = input.relevance.edges
    .filter((e) => e.kind === "data" && ids.has(e.from) && ids.has(e.to))
    .map((e) => `cell ${idx.get(e.from)} -> cell ${idx.get(e.to)} via ${e.vars.join(", ")}`);
  const cells = input.code.map((c, i) => `## cell ${i + 1}\n${c.code}`).join("\n\n");
  const prompt =
    `Code cells from a computational notebook:\n\n${clip(cells, MAX_CODE_CHARS)}\n\n` +
    `Data-flow graph between these cells (variable def -> use):\n${edges.join("\n") || "(no dependencies)"}\n\n` +
    `Write one slide title that summarises what this chain of cells accomplishes as a whole, following the data flow ` +
    `from its sources to its final results. Audience: ${AUDIENCE[input.settings.audience]}.`;
  const out = await callModel<{ title: string }>({
    system: "You summarise the structure of notebook code as short presentation slide titles. Output only the requested JSON.",
    prompt, schema: TITLE_SCHEMA, model: "sonnet",
  });
  return validateTitle(out.title);
}

/** model_2 generate: a plain code-summarisation title (sequence-to-sequence style, smaller model). */
export async function generateT5Title(input: { code: SelectedCode[]; settings: SlideSettings }) {
  const code = input.code.map((c) => c.code).join("\n\n");
  const prompt = `summarize: ${clip(code, MAX_CODE_CHARS)}`;
  const out = await callModel<{ title: string }>({
    system:
      "You are a code summarisation model. Given Python code prefixed with 'summarize:', return a short " +
      "noun-phrase title (2-6 words) describing what the code does. Output only the requested JSON.",
    prompt, schema: TITLE_SCHEMA, model: "haiku",
  });
  return validateTitle(out.title);
}

const BULLETS_SCHEMA = {
  type: "object",
  properties: {
    bullets: {
      type: "array",
      items: {
        type: "object",
        properties: { groupId: { type: "string" }, text: { type: "string" } },
        required: ["groupId", "text"],
      },
    },
  },
  required: ["bullets"],
};

function describeOutput(o: SelectedOutput): string {
  const out = o.output;
  if (out.kind === "image") return "[a figure/plot]";
  if (out.kind === "table") return `[a table] ${out.html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").slice(0, 400)}`;
  if (out.kind === "text") return out.text.slice(0, 400);
  return "";
}

/** model_3 generate: bullet points for each code group, following slide_settings. */
export async function generateBullets(input: { codeGroups: CodeGroup[]; outputs: SelectedOutput[]; settings: SlideSettings }) {
  const { codeGroups, outputs, settings } = input;
  const perGroup = Math.max(1, Math.floor(settings.maxBullets / codeGroups.length));
  const budget = Math.floor(MAX_CODE_CHARS / codeGroups.length) + 500;
  const blocks = codeGroups.map((g) => {
    const outs = outputs.filter((o) => g.cellIds.includes(o.cellId)).map(describeOutput).filter(Boolean);
    return `### group ${g.id}\n\`\`\`python\n${clip(g.code, budget)}\n\`\`\`\n` +
      (outs.length ? `Outputs:\n${outs.map((o) => "- " + o).join("\n")}\n` : "");
  }).join("\n");
  const prompt =
    `Groups of related notebook code cells (with their outputs):\n\n${blocks}\n\n` +
    `Write presentation bullet points that explain what each group does and what it found. ` +
    `Audience: ${AUDIENCE[settings.audience]}. At most ${perGroup} bullet(s) per group and ${settings.maxBullets} in total. ` +
    `Each bullet at most ${settings.maxWordsPerBullet} words, no trailing period, no markdown. ` +
    `Refer to concrete numbers from the outputs where available. Set groupId to the group's id (e.g. "${codeGroups[0].id}").`;
  const out = await callModel<{ bullets: { groupId: string; text: string }[] }>({
    system: "You turn notebook code into concise presentation bullet points. Output only the requested JSON.",
    prompt, schema: BULLETS_SCHEMA, model: "sonnet",
  });
  return validateBullets(out.bullets, codeGroups, settings);
}

/** Enforce the settings where the bullets are produced, not only in the prompt. */
export function validateBullets(raw: unknown, groups: CodeGroup[], settings: SlideSettings): Bullet[] {
  if (!Array.isArray(raw)) throw new Error("bullets is not an array");
  const byId = new Map(groups.map((g) => [g.id, g]));
  const result: Bullet[] = [];
  for (const b of raw) {
    if (!b || typeof b.text !== "string") continue;
    const g = byId.get(b.groupId) ?? groups[0];
    let text = b.text.replace(/^[-•*\s]+/, "").replace(/[\r\n]+/g, " ").replace(/\.\s*$/, "").trim();
    if (!text) continue;
    const w = words(text);
    if (w.length > settings.maxWordsPerBullet) text = w.slice(0, settings.maxWordsPerBullet).join(" ") + "…";
    result.push({ groupId: g.id, text, cellIds: g.cellIds });
  }
  if (!result.length) throw new Error("model returned no usable bullets");
  return result.slice(0, settings.maxBullets);
}
