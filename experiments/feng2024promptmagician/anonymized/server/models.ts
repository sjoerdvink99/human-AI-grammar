// The two model roles of the design, each with its own prompt and configuration.
import { createHash } from "node:crypto";
import { callModel } from "./model.ts";
import { AXES, sanitizeSvg, validateVector } from "../src/shared/tools.ts";
import type { GenerationRequest, Vector } from "../src/shared/types.ts";

// ------------------------------------------------------------------ model_1: [model_1 generate]~  r4 → r5

const GENERATOR_SYSTEM = `You are an image generator that draws with SVG.
Given a text-to-image prompt and rendering parameters, produce ONE self-contained SVG illustration that depicts the prompt.
Rules: root <svg> with xmlns and viewBox="0 0 256 256"; only basic shapes, paths, gradients and groups;
no <script>, no <foreignObject>, no external references, no text elements unless the prompt asks for text;
keep it under 5000 characters. Fill the whole canvas with a background. Make visual choices (colour, composition,
mood) that reflect every modifier in the prompt.`;

export async function generateImage(req: GenerationRequest): Promise<string> {
  const prompt = `Prompt: ${req.prompt}
Rendering style: ${req.style}
Level of detail: ${req.detail} of 5 (1 = very few shapes, 5 = many shapes and fine detail)
Colour palette: ${req.palette}
Variation seed: ${req.seed} (use it to vary composition between drawings of similar prompts)
Return JSON {"svg": "<svg ...>...</svg>"}.`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel<{ svg: string }>({
      role: "model_1",
      system: GENERATOR_SYSTEM,
      prompt,
      schema: { type: "object", properties: { svg: { type: "string" } }, required: ["svg"] },
    });
    const svg = sanitizeSvg(out?.svg ?? "");
    if (svg) return svg;
  }
  throw new Error(`model_1 produced no valid SVG for ${req.id}`);
}

// ------------------------------------------------------------------ model_2: [model_2 translate]  text|image → vector

const EMBEDDER_SYSTEM = `You are an embedding model that maps texts and images into one shared concept space.
For each item, rate how strongly it expresses each concept axis on an integer scale 0-9
(0 = absent, 9 = dominant). Texts are prompts or search queries: rate what an image matching the text would show.
Images are given as SVG source: mentally render them and rate what is visibly depicted.
Rate texts and images with the same standard so they are comparable. Return exactly one vector per item, in order.`;

export interface EmbedItem {
  kind: "text" | "image";
  content: string;
}

const cache = new Map<string, Vector>();
const keyOf = (it: EmbedItem) => createHash("sha1").update(it.kind + "\0" + it.content).digest("hex");

const BATCH = 8;

/** Embeds items with model_2. Unchanged items reuse earlier vectors (same content → same representation). */
export async function embed(items: EmbedItem[]): Promise<Vector[]> {
  const keys = items.map(keyOf);
  const todo = [...new Set(keys.filter((k) => !cache.has(k)))];
  const byKey = new Map(items.map((it, i) => [keys[i], it]));
  const batches: string[][] = [];
  for (let i = 0; i < todo.length; i += BATCH) batches.push(todo.slice(i, i + BATCH));
  await Promise.all(batches.map((b) => embedBatch(b.map((k) => byKey.get(k)!)).then((vs) => b.forEach((k, i) => cache.set(k, vs[i])))));
  return keys.map((k) => cache.get(k)!);
}

async function embedBatch(items: EmbedItem[]): Promise<Vector[]> {
  const axes = AXES.map((a, i) => `${i}: ${a}`).join("\n");
  const body = items
    .map((it, i) => `### Item ${i} (${it.kind})\n${it.kind === "image" ? it.content : JSON.stringify(it.content)}`)
    .join("\n\n");
  const prompt = `Concept axes (${AXES.length}):\n${axes}\n\n${body}\n\nReturn {"vectors": [[${AXES.length} integers] for each of the ${items.length} items, in order]}.`;
  const schema = {
    type: "object",
    properties: {
      vectors: {
        type: "array",
        minItems: items.length,
        maxItems: items.length,
        items: { type: "array", minItems: AXES.length, maxItems: AXES.length, items: { type: "integer", minimum: 0, maximum: 9 } },
      },
    },
    required: ["vectors"],
  };
  for (let attempt = 0; attempt < 2; attempt++) {
    const out = await callModel<{ vectors: unknown[] }>({ role: "model_2", system: EMBEDDER_SYSTEM, prompt, schema });
    const vs = (out?.vectors ?? []).map((v) => validateVector(v));
    if (vs.length === items.length && vs.every(Boolean)) return vs as Vector[];
  }
  throw new Error("model_2 returned invalid vectors");
}
