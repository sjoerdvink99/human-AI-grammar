// model_2 translate (process 3): modifiers → embeddings.
// The text-encoder role of the image model is realised by Claude scoring each modifier on fixed,
// named style axes; the vectors are cached on disk so popular modifiers are embedded once.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { callModel } from "./provider.ts";
import { normaliseModifier } from "../../shared/prompt.ts";

export const STYLE_AXES = [
  "photographic realism", "painterly / traditional media", "digital / CG rendering", "drawing / line work",
  "animation / cartoon", "detail & sharpness", "lighting drama", "warm palette", "cool palette", "darkness / moodiness",
  "fantasy / magic", "futuristic / sci-fi", "vintage / historical", "softness / dreaminess", "camera / lens technique",
  "image-quality booster",
] as const;

const DIM = STYLE_AXES.length;
const CACHE_DIR = new URL("../data/cache/", import.meta.url);
const CACHE_FILE = new URL("embeddings.json", CACHE_DIR);

let cache: Record<string, number[]> = {};
if (existsSync(CACHE_FILE)) {
  try { cache = JSON.parse(readFileSync(CACHE_FILE, "utf8")); } catch { cache = {}; }
}

const EmbedOutput = z.object({
  vectors: z.array(z.object({ modifier: z.string(), scores: z.array(z.number().min(0).max(1)).length(DIM) })),
});

const SYSTEM = `You are the text encoder of an image-generation model. Embed each prompt modifier as a vector of
${DIM} scores in [0,1], one per axis, in this exact order:
${STYLE_AXES.map((a, i) => `${i}. ${a}`).join("\n")}
Score how strongly the modifier pushes a generated image along each axis. Return one vector per modifier, echoing the modifier exactly.`;

async function embedBatch(mods: string[]): Promise<void> {
  const out = await callModel({
    role: "model_2",
    system: SYSTEM,
    prompt: `Modifiers:\n${mods.map((m) => `- ${m}`).join("\n")}`,
    schema: EmbedOutput,
    timeoutMs: 180_000,
  });
  for (const v of out.vectors) cache[normaliseModifier(v.modifier)] = v.scores;
  const missing = mods.filter((m) => !cache[m]);
  if (missing.length) throw new Error(`model_2 did not embed: ${missing.join(", ")}`);
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(CACHE_FILE, JSON.stringify(cache));
}

/** Returns embeddings for all given modifiers (cached ones are not recomputed). */
export async function embedModifiers(modifiers: string[]): Promise<Record<string, number[]>> {
  const norm = [...new Set(modifiers.map(normaliseModifier))];
  const todo = norm.filter((m) => !cache[m]);
  const batches: string[][] = [];
  for (let i = 0; i < todo.length; i += 30) batches.push(todo.slice(i, i + 30));
  await Promise.all(batches.map(embedBatch));
  return Object.fromEntries(norm.map((m) => [m, cache[m]]));
}
