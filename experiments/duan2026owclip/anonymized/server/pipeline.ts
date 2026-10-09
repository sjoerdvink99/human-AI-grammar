/** Model steps and the tool steps that sit directly around them. */
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { callModel } from "./model.ts";
import { CATEGORIES, CROP_DIR, SCENE_DIR, state, save, type Crop, type Category } from "./store.ts";

/** The shared 48-dimension descriptor space of model_2 (r5 and r25 live here). */
export const DESCRIPTORS = [
  "red", "orange", "yellow", "green", "blue", "purple", "pink", "brown", "black", "white", "gray",
  "round", "rectangular", "triangular", "star_shaped", "elongated", "irregular_shape",
  "striped", "dotted", "checkered", "solid_colored", "textured", "glossy",
  "animal", "person", "face", "plant", "vehicle", "food", "building", "furniture", "tool_or_device", "text_or_writing", "sky", "water",
  "small", "large", "bright", "dark", "colorful", "outlined", "natural", "man_made", "indoor", "outdoor", "soft", "metallic", "symmetric",
] as const;

const descriptorJsonSchema = {
  type: "object",
  properties: Object.fromEntries(DESCRIPTORS.map((d) => [d, { type: "integer", minimum: 0, maximum: 10 }])),
  required: [...DESCRIPTORS],
};
const descriptorZod = z.object(Object.fromEntries(DESCRIPTORS.map((d) => [d, z.number().min(0).max(10)]))) as z.ZodType<
  Record<string, number>
>;
const toVector = (scores: Record<string, number>) => DESCRIPTORS.map((d) => (scores[d] ?? 0) / 10);

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

export async function runJob(name: string, total: number, fn: (tick: (n?: number) => void) => Promise<void>) {
  if (state.job?.running) throw new Error(`a job is already running: ${state.job.name}`);
  state.job = { name, done: 0, total, running: true };
  save();
  const tick = (n = 1) => {
    if (state.job) state.job.done += n;
    save();
  };
  fn(tick)
    .then(() => {
      if (state.job) state.job.running = false;
      save();
    })
    .catch((e) => {
      console.error(e);
      if (state.job) Object.assign(state.job, { running: false, error: String(e.message ?? e) });
      save();
    });
}

// ======================================================================= Process 1
/** [model_1 extract] r1 → r2: object bounding boxes per scene, cropped with sharp. */
export async function extractCrops(tick: () => void) {
  const pending = state.scenes.filter((s) => !s.extracted);
  const schema = z.object({
    objects: z.array(z.object({ caption: z.string(), box: z.array(z.number()).length(4) })).max(12),
  });
  const jsonSchema = {
    type: "object",
    properties: {
      objects: {
        type: "array",
        maxItems: 12,
        items: {
          type: "object",
          properties: {
            caption: { type: "string" },
            box: { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4 },
          },
          required: ["caption", "box"],
        },
      },
    },
    required: ["objects"],
  };
  await Promise.all(
    pending.map(async (scene) => {
      const prompt =
        `Read the image file ${scene.file} (it is ${scene.width}x${scene.height} pixels).\n` +
        `List every distinct, clearly visible object or figure in it (at most 12). For each give a caption ` +
        `of at most 6 words and a tight bounding box [x0, y0, x1, y1] in normalised coordinates from 0 to 1000 ` +
        `(0,0 = top-left, 1000,1000 = bottom-right). Do not include the background itself.`;
      const out = await callModel("model_1", prompt, { schema, jsonSchema, readDir: SCENE_DIR });
      let i = 0;
      for (const o of out.objects) {
        let [x0, y0, x1, y1] = o.box.map((v) => Math.max(0, Math.min(1000, v)));
        if (x1 < x0) [x0, x1] = [x1, x0];
        if (y1 < y0) [y0, y1] = [y1, y0];
        const px = [x0, y0, x1, y1].map((v, k) => Math.round((v / 1000) * (k % 2 ? scene.height : scene.width)));
        // pad 6% so the object is fully inside the crop
        const padX = Math.round((px[2] - px[0]) * 0.06), padY = Math.round((px[3] - px[1]) * 0.06);
        const left = Math.max(0, px[0] - padX), top = Math.max(0, px[1] - padY);
        const width = Math.min(scene.width - left, px[2] - px[0] + 2 * padX);
        const height = Math.min(scene.height - top, px[3] - px[1] + 2 * padY);
        if (width < 8 || height < 8) continue;
        const id = `${scene.id}_c${i++}`;
        const file = `${id}.png`;
        await sharp(path.join(SCENE_DIR, scene.file))
          .extract({ left, top, width, height })
          .resize(256, 256, { fit: "inside", withoutEnlargement: false })
          .png()
          .toFile(path.join(CROP_DIR, file));
        state.crops.push({ id, sceneId: scene.id, file, box: [left, top, left + width, top + height], caption: o.caption });
      }
      scene.extracted = true;
      tick();
    }),
  );
}

/** [model_2 assign] r2 → r3: category per crop from a fixed set. */
export async function assignCategories(tick: (n: number) => void) {
  const pending = state.crops.filter((c) => !c.category);
  const schema = z.object({ items: z.array(z.object({ file: z.string(), category: z.enum(CATEGORIES) })) });
  const jsonSchema = {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { file: { type: "string" }, category: { type: "string", enum: [...CATEGORIES] } },
          required: ["file", "category"],
        },
      },
    },
    required: ["items"],
  };
  await Promise.all(
    chunk(pending, 10).map(async (batch) => {
      const prompt =
        `Read each of these image files: ${batch.map((c) => c.file).join(", ")}.\n` +
        `Assign each image exactly one category from: ${CATEGORIES.join(", ")}.\n` +
        `Use "unusable" if the image is mostly empty background, cut off so the object cannot be recognised, ` +
        `or contains several unrelated objects. Return one item per file.`;
      const out = await callModel("model_2", prompt, { schema, jsonSchema, readDir: CROP_DIR });
      const byFile = new Map(out.items.map((it) => [it.file.replace(/^.*\//, ""), it.category as Category]));
      for (const c of batch) c.category = byFile.get(c.file) ?? "unusable";
      tick(batch.length);
    }),
  );
}

/** [tool_2 select] r2 + r3 → r4: keep crops whose category is not "unusable". */
export function selectUsable() {
  state.r4Ids = state.crops.filter((c) => c.category && c.category !== "unusable").map((c) => c.id);
  save();
}

const batchDescriptorSchema = (key: "file" | "text") => ({
  jsonSchema: {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { [key]: { type: "string" }, scores: descriptorJsonSchema },
          required: [key, "scores"],
        },
      },
    },
    required: ["items"],
  },
  schema: z.object({ items: z.array(z.object({ [key]: z.string(), scores: descriptorZod })) }) as unknown as z.ZodType<{
    items: ({ scores: Record<string, number> } & Record<string, unknown>)[];
  }>,
});

const DESCRIPTOR_RUBRIC =
  `Score each descriptor from 0 (absent / not implied) to 10 (strongly present / strongly implied). ` +
  `Descriptors: ${DESCRIPTORS.join(", ")}.`;

/** [model_2 translate] r4 → r5: image → descriptor-space embedding. */
export async function embedImages(tick: (n: number) => void) {
  const ids = new Set(state.r4Ids);
  const pending = state.crops.filter((c) => ids.has(c.id) && !c.embedding);
  const { schema, jsonSchema } = batchDescriptorSchema("file");
  await Promise.all(
    chunk(pending, 6).map(async (batch) => {
      const prompt =
        `Read each of these image files: ${batch.map((c) => c.file).join(", ")}.\n` +
        `For each image, describe its main object on the fixed descriptor scale. ${DESCRIPTOR_RUBRIC} ` +
        `Return one item per file.`;
      const out = await callModel("model_2", prompt, { schema, jsonSchema, readDir: CROP_DIR });
      const byFile = new Map(out.items.map((it) => [String(it.file).replace(/^.*\//, ""), it.scores]));
      for (const c of batch) {
        const s = byFile.get(c.file);
        if (s) c.embedding = toVector(s);
      }
      tick(batch.length);
    }),
  );
  // crops the model skipped cannot be placed in the space; drop them from r4
  state.r4Ids = state.r4Ids.filter((id) => state.crops.find((c) => c.id === id)?.embedding);
}

// ======================================================================= Process 4
/** [tool_2 compose] r10 → r14 */
export function composePhrasePrompt(conceptName: string): string {
  return (
    `A person is teaching an image classifier the visual concept "${conceptName}".\n` +
    `Write 12 short, distinct descriptive phrases (2–8 words each) describing what images of ` +
    `"${conceptName}" look like: visual attributes such as colour, shape, texture, parts, and typical context. ` +
    `Put each phrase on its own line, numbered "1." to "12.". Do not add any other text. ` +
    `Return the list as the "text" field.`
  );
}

/** [model_3 generate]~ r14 → r15 */
export async function generatePhrases(prompt: string): Promise<string> {
  const out = await callModel("model_3", prompt, {
    schema: z.object({ text: z.string().min(1) }),
    jsonSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  });
  return out.text;
}

/** [tool_2 decompose] r15 → r16: split into phrases and validate. */
export function decomposePhrases(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/\r?\n|;/)
    .map((l) => l.replace(/^\s*(\d+[.)]|[-*•])\s*/, "").replace(/^["']|["']$/g, "").trim())
    .filter((l) => l.length >= 2 && l.length <= 80)
    .filter((l) => {
      const k = l.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, 20);
}

// ======================================================================= Process 5
/** [model_2 evaluate] r10 + r4 → r18: relevance 0–1 of every usable crop to the concept. */
export async function scoreRelevance(conceptName: string, crops: Crop[], tick: (n: number) => void) {
  const schema = z.object({ items: z.array(z.object({ file: z.string(), score: z.number().min(0).max(100) })) });
  const jsonSchema = {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { file: { type: "string" }, score: { type: "integer", minimum: 0, maximum: 100 } },
          required: ["file", "score"],
        },
      },
    },
    required: ["items"],
  };
  const result: Record<string, number> = {};
  await Promise.all(
    chunk(crops, 10).map(async (batch) => {
      const prompt =
        `Read each of these image files: ${batch.map((c) => c.file).join(", ")}.\n` +
        `For each image, score from 0 to 100 how well it shows the visual concept "${conceptName}" ` +
        `(0 = clearly not, 50 = ambiguous, 100 = clear example). Return one item per file.`;
      const out = await callModel("model_2", prompt, { schema, jsonSchema, readDir: CROP_DIR });
      const byFile = new Map(out.items.map((it) => [it.file.replace(/^.*\//, ""), it.score / 100]));
      for (const c of batch) if (byFile.has(c.file)) result[c.id] = byFile.get(c.file)!;
      tick(batch.length);
    }),
  );
  return result;
}

// ======================================================================= Process 6
/** [model_2 translate] r10 + r17 → r25: text → descriptor-space embedding. */
export async function embedTexts(texts: string[]): Promise<{ text: string; vector: number[] }[]> {
  const { schema, jsonSchema } = batchDescriptorSchema("text");
  const out = await callModel(
    "model_2",
    `For each of these short texts, score what an image matching the text would look like on the fixed descriptor scale. ` +
      `${DESCRIPTOR_RUBRIC}\nTexts:\n${texts.map((t, i) => `${i + 1}. ${t}`).join("\n")}\n` +
      `Return one item per text, copying the text exactly into the "text" field.`,
    { schema, jsonSchema },
  );
  return texts.map((t, i) => {
    const hit = out.items.find((it) => String(it.text).trim().toLowerCase() === t.toLowerCase()) ?? out.items[i];
    if (!hit) throw new Error(`model_2 did not embed "${t}"`);
    return { text: t, vector: toVector(hit.scores) };
  });
}
