// model_2 = sentence embedding model (processes 8, 9, 10).
// No embedding API is available, so the embedding is produced by the language model via the
// shared provider: it scores a text on a fixed list of semantic axes (0–10), giving a 48-d vector.
// Asymmetric: passages (style descriptions) and queries (search phrases / subjects) use
// different instructions, so a subject like "flood" maps to the styles that suit it.
import { callModel } from "./provider.ts";

const MODEL_2 = process.env.MODEL_2 ?? "haiku";

export const AXES: string[] = [
  // visual technique
  "photographic realism", "hand-painted brushwork", "drawn line work", "printmaking texture", "digital / computer-made",
  "3D / sculptural", "flat graphic shapes", "collage / cut paper", "geometric abstraction", "organic / flowing forms",
  "high detail", "minimal / sparse", "bold saturated color", "muted / pastel color", "monochrome / black and white",
  "high contrast / dramatic light", "soft / diffuse light", "textured / rough surface", "clean / polished surface", "pattern / ornament",
  // era & culture
  "pre-modern / historical", "early 20th century", "mid-century", "contemporary", "futuristic",
  "East Asian tradition", "Western fine art tradition", "popular / commercial culture", "folk / craft tradition", "scientific / technical",
  // mood
  "calm / serene", "joyful / playful", "dark / ominous", "melancholic / sad", "energetic / dynamic",
  "dreamlike / fantastical", "serious / documentary", "romantic / emotional", "ironic / satirical", "nostalgic",
  // subject affinity
  "people and portraits", "nature and landscape", "cities and architecture", "machines and technology", "politics and society",
  "objects and still life", "animals", "data and information",
];

const DIM = AXES.length;

function schemaFor(n: number) {
  return {
    type: "object",
    properties: {
      vectors: {
        type: "array",
        minItems: n,
        maxItems: n,
        items: { type: "array", items: { type: "number" }, minItems: DIM, maxItems: DIM },
      },
    },
    required: ["vectors"],
  };
}

const PASSAGE_INSTRUCTION =
  "Each text describes an artistic style. For each text, rate from 0 to 10 how strongly the style exhibits each axis.";
const QUERY_INSTRUCTION =
  "Each text is a search query from an illustrator: either a phrase describing a desired artistic style, or a subject " +
  "they want to illustrate. For each text, rate from 0 to 10 how strongly an artistic style suited to this query " +
  "should exhibit each axis.";

async function embed(texts: string[], kind: "passage" | "query"): Promise<number[][]> {
  const prompt =
    `${kind === "passage" ? PASSAGE_INSTRUCTION : QUERY_INSTRUCTION}\n\n` +
    `Axes (in order, ${DIM}):\n${AXES.map((a, i) => `${i + 1}. ${a}`).join("\n")}\n\n` +
    `Texts (${texts.length}):\n${texts.map((t, i) => `${i + 1}. ${t}`).join("\n")}\n\n` +
    `Return \`vectors\`: one array of ${DIM} numbers per text, in the same order.`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data } = await callModel<{ vectors: number[][] }>({
      system: "You are a sentence encoder. You map texts to numeric vectors. Answer only with the requested JSON.",
      prompt,
      schema: schemaFor(texts.length),
      model: MODEL_2,
      timeoutMs: 300_000,
    });
    const v = data?.vectors;
    if (Array.isArray(v) && v.length === texts.length && v.every((r) => Array.isArray(r) && r.length === DIM)) {
      return v.map((r) => r.map((x) => (Number.isFinite(x) ? Math.max(0, Math.min(10, x)) : 0)));
    }
  }
  throw new Error("model_2 returned malformed vectors");
}

/** Process 8, model_2 translate: style_knowledge_base_1* → style_embeddings_1*.
 * One text per call by default: multi-text batches let the model misalign rows. */
export async function embedPassages(texts: string[], batch = 1, parallel = 6): Promise<number[][]> {
  const batches: string[][] = [];
  for (let i = 0; i < texts.length; i += batch) batches.push(texts.slice(i, i + batch));
  const results: number[][][] = new Array(batches.length);
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const i = next++;
      results[i] = await embed(batches[i], "passage");
    }
  };
  await Promise.all(Array.from({ length: Math.min(parallel, batches.length) }, worker));
  return results.flat();
}

/** Processes 9 & 10, model_2 translate: style_query_1 / style_subject_1 → query embedding. */
export async function embedQuery(text: string): Promise<number[]> {
  return (await embed([text], "query"))[0];
}
