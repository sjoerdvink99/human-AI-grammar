// One function per model operation in design.json. Each prompt is built only from the
// representations in the state that precedes the operation.
import { callModel } from "./llm.ts";
import { sanitizeSvg, validateDescriptions, validateKeywordsList } from "./validate.ts";
import type { Keywords, ScoredDescription } from "../shared/types.ts";

const MODEL_TEXT = process.env.MODEL_TEXT ?? "sonnet";
const MODEL_IMAGE = process.env.MODEL_IMAGE ?? "sonnet";
const MODEL_VISION = process.env.MODEL_VISION ?? "sonnet";

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      console.warn("[retry]", (e as Error).message);
    }
  }
  throw last;
}

const descriptionsSchema = (n: number) => ({
  type: "object",
  properties: {
    descriptions: {
      type: "array",
      minItems: n,
      maxItems: n,
      items: {
        type: "object",
        properties: {
          title: { type: "string", description: "short evocative name, 2-6 words" },
          description: { type: "string", description: "60-120 word visual concept description" },
        },
        required: ["title", "description"],
      },
    },
  },
  required: ["descriptions"],
});

const SCORE_GUIDE = `Creative score scale: 0.0 = faithful, conventional, closely follows the brief; 0.5 = clear twist on the brief; 1.0 = bold, surprising, unconventional reinterpretation that still answers the brief.`;

function scoreList(scores: number[]) {
  return scores.map((s, i) => `  ${i + 1}. creative score ${s.toFixed(2)}`).join("\n");
}

const CONCEPT_SYSTEM = `You are a senior environment concept artist helping a designer in early ideation.
You write concise, purely visual concept descriptions of environments/scenes: setting, key structures and props, composition, art style, lighting and atmosphere, colour palette, and camera/shot angle. No story prose, no characters' inner thoughts. Return only the requested JSON.`;

/**
 * model_2 generate — processes 1, 2 and 7.
 * P1: design_instruction + creative_scores → idea_descriptions
 * P2: design_instruction + image_caption + creative_scores → image_idea_descriptions
 * P7: idea_description + next_scene_instruction + creative_scores → next_idea_descriptions
 */
export async function brainstormDescriptions(input: {
  designInstruction: string;
  creativeScores: number[];
  imageCaption?: string;
  baseDescription?: string;
}): Promise<ScoredDescription[]> {
  const n = input.creativeScores.length;
  const parts: string[] = [];
  if (input.baseDescription) {
    parts.push(
      `Existing concept (the current scene):\n"""${input.baseDescription}"""`,
      `The designer wants a RELATED NEW SCENE in the same world: "${input.designInstruction}".`,
      `Brainstorm ${n} diverse concepts for that new scene. Keep the world's visual language (style, materials, palette family) consistent with the existing concept, but show a different place, moment or viewpoint as requested.`,
    );
  } else {
    parts.push(`Design specification from the designer:\n"""${input.designInstruction}"""`);
    if (input.imageCaption) {
      parts.push(
        `The designer also provided a reference image, described as:\n"""${input.imageCaption}"""\nUse the image as inspiration for the concepts (its subject, mood or style), combined with the specification.`,
      );
    }
    parts.push(`Brainstorm ${n} clearly different visual concepts that answer the specification.`);
  }
  parts.push(
    SCORE_GUIDE,
    `Produce exactly ${n} descriptions in this order, each matching its creative score:\n${scoreList(input.creativeScores)}`,
    `Make the concepts diverse from each other (different compositions, palettes, times of day, architectural ideas).`,
  );
  return withRetry(async () => {
    const r = await callModel({
      role: "model_2",
      system: CONCEPT_SYSTEM,
      prompt: parts.join("\n\n"),
      jsonSchema: descriptionsSchema(n),
      model: MODEL_TEXT,
    });
    return validateDescriptions(r.json, input.creativeScores);
  });
}

/** model_3 extract — descriptions* → keywords* (six facets each). */
export async function extractKeywords(descriptions: string[]): Promise<Keywords[]> {
  const n = descriptions.length;
  const facet = { type: "array", items: { type: "string" }, minItems: 1, maxItems: 5 };
  const schema = {
    type: "object",
    properties: {
      items: {
        type: "array",
        minItems: n,
        maxItems: n,
        items: {
          type: "object",
          properties: {
            theme: facet,
            content: facet,
            artStyle: facet,
            lighting: facet,
            colorPalette: facet,
            shotAngle: facet,
          },
          required: ["theme", "content", "artStyle", "lighting", "colorPalette", "shotAngle"],
        },
      },
    },
    required: ["items"],
  };
  const prompt = `For each concept description below, extract its key visual elements as short search-friendly keywords (1-3 words each, 1-5 per facet), grouped by facet:
- theme: overall theme / genre / setting type
- content: concrete objects, structures, landscape elements
- artStyle: art style or medium
- lighting: lighting and atmosphere
- colorPalette: dominant colours
- shotAngle: camera / shot angle and framing
Only use elements actually present in the description. Return exactly ${n} items in the same order.

${descriptions.map((d, i) => `[${i + 1}] ${d}`).join("\n\n")}`;
  return withRetry(async () => {
    const r = await callModel({
      role: "model_3",
      system: "You extract structured visual keywords from concept-art descriptions. Return only the requested JSON.",
      prompt,
      jsonSchema: schema,
      model: MODEL_TEXT,
    });
    return validateKeywordsList(r.json, n);
  });
}

/**
 * model_4 generate — description (+ keywords) → image.
 * No local text-to-image model is available, so the image model is realised as an LLM painting an SVG.
 * Replace this function's body to use a real image-generation API.
 */
export async function generateImage(description: string, keywords?: Keywords): Promise<string> {
  const kw = keywords
    ? `\nKey elements: ${Object.entries(keywords)
        .map(([k, v]) => `${k}: ${(v as string[]).join(", ")}`)
        .join("; ")}`
    : "";
  const prompt = `Paint this environment concept as an SVG illustration.

Concept: ${description}${kw}

Requirements:
- <svg viewBox="0 0 640 360"> (16:9), fill the whole canvas, no text or labels.
- Painterly concept-art look: sky/background gradients, layered silhouettes for depth, atmospheric perspective (lighter, desaturated far layers), clear focal point, light source matching the description.
- Follow the colour palette and shot angle of the concept.
- Use only basic SVG elements, gradients and filters; no <script>, no external images, no <text>.
- Keep it under ~12 KB.
Output only the SVG markup.`;
  return withRetry(async () => {
    const r = await callModel({
      role: "model_4",
      system: "You are an image generation model that outputs a single self-contained SVG concept painting and nothing else.",
      prompt,
      model: MODEL_IMAGE,
      timeoutMs: 240_000,
    });
    return sanitizeSvg(r.text);
  });
}

/** model_1 translate — image → caption (processes 2 and 5). */
export async function captionImage(imagePath: string): Promise<string> {
  return withRetry(async () => {
    const r = await callModel({
      role: "model_1",
      system:
        "You are a vision-language model that captions images for environment concept designers. Reply with the caption only.",
      prompt:
        "Describe this image in 2-4 sentences for a concept designer: the scene/subject, key structures and objects, art style or photographic quality, lighting and atmosphere, colour palette, and viewpoint.",
      imagePaths: [imagePath],
      model: MODEL_VISION,
    });
    const caption = r.text.trim();
    if (caption.length < 20) throw new Error("caption too short");
    return caption;
  });
}

/** model_5 modify — idea_description + search_keyword + reference_caption + creative_scores → combined_descriptions. */
export async function combineDescriptions(input: {
  ideaDescription: string;
  searchKeyword: string;
  referenceCaption: string;
  creativeScores: number[];
}): Promise<ScoredDescription[]> {
  const n = input.creativeScores.length;
  const prompt = `Current concept:\n"""${input.ideaDescription}"""

The designer researched the keyword "${input.searchKeyword}" and picked this reference image:\n"""${input.referenceCaption}"""

Revise the current concept by combining it with the reference, focusing on the "${input.searchKeyword}" aspect: bring over what the reference shows for that aspect while keeping the rest of the concept recognisable.

${SCORE_GUIDE}
Here the creative score controls how strongly and freely the reference is merged (0 = subtle adjustment, 1 = bold fusion).
Produce exactly ${n} revised descriptions in this order:\n${scoreList(input.creativeScores)}`;
  return withRetry(async () => {
    const r = await callModel({
      role: "model_5",
      system: CONCEPT_SYSTEM,
      prompt,
      jsonSchema: descriptionsSchema(n),
      model: MODEL_TEXT,
    });
    return validateDescriptions(r.json, input.creativeScores);
  });
}

/** model_6 modify — idea_description + refinement_instruction + creative_scores → instruction_refined_descriptions. */
export async function refineDescriptions(input: {
  ideaDescription: string;
  refinementInstruction: string;
  creativeScores: number[];
}): Promise<ScoredDescription[]> {
  const n = input.creativeScores.length;
  const prompt = `Current concept:\n"""${input.ideaDescription}"""

The designer asks for this change:\n"""${input.refinementInstruction}"""

Rewrite the concept applying the requested change. Keep everything the instruction does not ask to change.

${SCORE_GUIDE}
Here the creative score controls how freely the change is interpreted (0 = minimal literal edit, 1 = bold interpretation).
Produce exactly ${n} revised descriptions in this order:\n${scoreList(input.creativeScores)}`;
  return withRetry(async () => {
    const r = await callModel({
      role: "model_6",
      system: CONCEPT_SYSTEM,
      prompt,
      jsonSchema: descriptionsSchema(n),
      model: MODEL_TEXT,
    });
    return validateDescriptions(r.json, input.creativeScores);
  });
}
