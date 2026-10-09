// model_1 (task model) and model_3 (comparison model): Claude used as an image classifier
// and, for model_1, as a patch feature extractor whose "layers" are attribute sets.
import { z } from "zod";
import { callModel, mapLimit } from "./model.ts";
import { buildMosaic } from "./tools/images.ts";

/** Each "layer" is a fixed list of visual attributes; a patch's embedding is its rating on each. */
export const LAYERS: Record<string, string[]> = {
  low: [
    "red", "orange/yellow", "green", "blue", "purple", "white/very light", "black/very dark",
    "stripes", "dots/polka", "checkerboard", "grass/noisy texture", "smooth gradient", "flat uniform colour",
  ],
  high: [
    "curved boundary", "straight boundary", "sharp corner/vertex", "diagonal edge",
    "part of a foreground object", "pure background", "object cut off by the border", "high contrast between object and background",
  ],
};
LAYERS.all = [...LAYERS.low, ...LAYERS.high];

export const DEFAULT_TASK_MODEL = "sonnet";
export const COMPARISON_MODELS = ["haiku", "sonnet", "opus"];

const ASSIGN_BATCH = 12;
const EXTRACT_BATCH = 25;

/**
 * [model_1 assign] / [model_3 assign]: classify each image into one of `classes`.
 * Input: images. Output: one predicted label per image.
 */
export async function classifyImages(
  files: string[],
  classes: string[],
  model: string,
  role: string,
  onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const batches: string[][] = [];
  for (let i = 0; i < files.length; i += ASSIGN_BATCH) batches.push(files.slice(i, i + ASSIGN_BATCH));
  let done = 0;
  const results = await mapLimit(batches, 3, async (batch, b) => {
    const mosaic = await buildMosaic(batch, 4, 160, `${role}_assign_${model}_${b}`);
    const schema = z.object({ predictions: z.array(z.object({ index: z.number().int(), label: z.string() })) });
    const prompt =
      `You are an image classifier. Read the image file ${mosaic}. It is a contact sheet of ${batch.length} separate images, ` +
      `each numbered 1..${batch.length} in a white tag at its top-left corner (numbered left to right, top to bottom). ` +
      `Classify each image into exactly one of these classes: ${classes.join(", ")}. The class is the main object's shape. ` +
      `Reply ONLY with JSON: {"predictions":[{"index":1,"label":"<class>"}, ...]} with one entry for every index.`;
    const out = await callModel({ model, prompt, images: [mosaic], role }, schema, (v) => {
      const idx = new Set(v.predictions.map((p) => p.index));
      for (let i = 1; i <= batch.length; i++) if (!idx.has(i)) return `missing index ${i}`;
      const bad = v.predictions.find((p) => !classes.includes(p.label.toLowerCase().trim()));
      return bad ? `label "${bad.label}" is not one of ${classes.join(", ")}` : null;
    });
    done += batch.length;
    onProgress?.(done, files.length);
    return batch.map((_, i) => out.predictions.find((p) => p.index === i + 1)!.label.toLowerCase().trim());
  });
  return results.flat();
}

/**
 * [model_1 extract]: an embedding per patch from the chosen layer.
 * Each dimension is the model's 0–9 rating of one attribute, scaled to 0..1.
 */
export async function extractEmbeddings(
  files: string[],
  layer: string,
  model: string,
  tag: string,
  onProgress?: (done: number, total: number) => void,
): Promise<number[][]> {
  const dims = LAYERS[layer] ?? LAYERS.all;
  const batches: string[][] = [];
  for (let i = 0; i < files.length; i += EXTRACT_BATCH) batches.push(files.slice(i, i + EXTRACT_BATCH));
  let done = 0;
  const results = await mapLimit(batches, 4, async (batch, b) => {
    const mosaic = await buildMosaic(batch, 5, 112, `extract_${tag}_${layer}_${b}`);
    const schema = z.object({ items: z.array(z.object({ index: z.number().int(), v: z.array(z.number()) })) });
    const prompt =
      `You are a visual feature extractor. Read the image file ${mosaic}. It is a contact sheet of ${batch.length} small image patches, ` +
      `numbered 1..${batch.length} in white tags (left to right, top to bottom). Ignore the tags and the grey gaps.\n` +
      `For every patch, rate how strongly each of these ${dims.length} attributes is present, as an integer 0 (absent) to 9 (dominant), in this order:\n` +
      dims.map((d, i) => `${i + 1}. ${d}`).join("\n") +
      `\nReply ONLY with JSON: {"items":[{"index":1,"v":[${dims.length} integers]}, ...]} with one entry per patch.`;
    const out = await callModel({ model, prompt, images: [mosaic], role: "model_1 extract" }, schema, (v) => {
      for (let i = 1; i <= batch.length; i++) {
        const it = v.items.find((x) => x.index === i);
        if (!it) return `missing index ${i}`;
        if (it.v.length !== dims.length) return `index ${i} has ${it.v.length} values, expected ${dims.length}`;
      }
      return null;
    });
    done += batch.length;
    onProgress?.(done, files.length);
    return batch.map((_, i) => out.items.find((x) => x.index === i + 1)!.v.map((n) => Math.max(0, Math.min(9, n)) / 9));
  });
  return results.flat();
}
