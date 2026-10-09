/**
 * [model_2 translate]  text or image -> embedding
 * Stand-in for a contrastive vision-language encoder (CLIP-like). Claude scores
 * each input on a fixed set of visual-concept axes; texts and images land in
 * the same space so cosine similarity compares them. Results are cached on disk.
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { callModelJSON, providerInfo } from "./modelProvider";
import { normalize } from "../shared/tools/vec";

export const AXES = [
  "person or portrait", "animal or creature", "natural landscape", "city or architecture", "interior or object still life",
  "vehicle or machine", "fantasy or magic", "science fiction or futuristic", "historical or medieval", "food or drink",
  "water, sea or underwater", "sky, clouds or space", "plants, flowers or forest", "snow or winter", "fire or heat",
  "photorealistic", "painterly (oil or watercolor)", "illustration or cartoon", "anime or manga", "3d render", "sketch or line art", "pixel or low-poly",
  "bright and light", "dark and moody", "warm colors", "cool colors", "vibrant saturated colors", "muted or monochrome",
  "highly detailed or intricate", "simple or minimal", "cute or whimsical", "epic or dramatic",
];

const CACHE_DIR = "data/cache";
const CACHE_FILE = `${CACHE_DIR}/model2.json`;
mkdirSync(CACHE_DIR, { recursive: true });
const cache: Record<string, number[]> = existsSync(CACHE_FILE) ? JSON.parse(readFileSync(CACHE_FILE, "utf8")) : {};
let saveTimer: NodeJS.Timeout | null = null;
function persist() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeFileSync(CACHE_FILE, JSON.stringify(cache));
  }, 500);
}

const SYSTEM = `You are a frozen contrastive vision-language encoder. You map texts and images into one shared embedding space whose dimensions are fixed visual concepts. You are deterministic and consistent: the same content always gets the same scores, and a text and an image showing the same thing get similar scores. Output only JSON.`;

const axesList = AXES.map((a, i) => `${i}: ${a}`).join("\n");

function textPrompt(texts: string[]) {
  return `Concept axes:\n${axesList}\n\nFor each input TEXT, score how strongly an image matching that text would express each concept: integer 0-10 (0 = absent or contradicted, 10 = defining). Respect negation: "not bright" must score low on "bright and light". Unspecified style axes get low scores.
Return {"vectors": [[${AXES.length} integers], ...]} with exactly ${texts.length} vectors in input order.

Inputs:
${texts.map((t, i) => `${i + 1}. ${JSON.stringify(t)}`).join("\n")}`;
}

function imagePrompt(svgs: string[]) {
  return `Concept axes:\n${axesList}\n\nEach input is an IMAGE given as SVG source. Imagine the rendered picture and score how strongly it visually expresses each concept: integer 0-10 (0 = absent, 10 = defining). Judge what is depicted and how it looks (colours, brightness, style), not the code.
Return {"vectors": [[${AXES.length} integers], ...]} with exactly ${svgs.length} vectors in input order.

${svgs.map((s, i) => `--- IMAGE ${i + 1} ---\n${s.length > 7000 ? s.slice(0, 7000) + "\n<!-- truncated -->" : s}`).join("\n\n")}`;
}

function toVector(scores: number[]): number[] {
  return normalize(scores.map((s) => Math.max(0, Math.min(10, Number(s) || 0)) / 10 - 0.25));
}

function validator(n: number) {
  return (v: unknown) => {
    const vectors = (v as { vectors?: unknown }).vectors;
    if (!Array.isArray(vectors) || vectors.length !== n) throw new Error(`model_2 returned ${Array.isArray(vectors) ? vectors.length : 0} vectors, expected ${n}`);
    return vectors.map((row) => {
      if (!Array.isArray(row) || row.length !== AXES.length) throw new Error("model_2 vector has wrong dimension");
      return toVector(row as number[]);
    });
  };
}

const key = (kind: string, content: string) =>
  createHash("sha1").update(`${providerInfo().models.model_2}|${kind}|${content}`).digest("hex");

async function encodeBatched(kind: "text" | "image", inputs: string[], batch: number, onProgress?: (done: number, total: number) => void) {
  const out: number[][] = new Array(inputs.length);
  const todo: number[] = [];
  inputs.forEach((s, i) => {
    const c = cache[key(kind, s)];
    if (c) out[i] = c;
    else todo.push(i);
  });
  let done = inputs.length - todo.length;
  onProgress?.(done, inputs.length);
  const chunks: number[][] = [];
  for (let i = 0; i < todo.length; i += batch) chunks.push(todo.slice(i, i + batch));
  const run = async (idx: number[]): Promise<void> => {
    const items = idx.map((i) => inputs[i]);
    let vectors: number[][];
    try {
      vectors = await callModelJSON(
        { role: "model_2", system: SYSTEM, prompt: kind === "text" ? textPrompt(items) : imagePrompt(items) },
        validator(items.length),
      );
    } catch (e) {
      // malformed batch (e.g. wrong number of vectors): split and retry smaller batches
      if (idx.length === 1) throw e;
      const h = Math.ceil(idx.length / 2);
      await Promise.all([run(idx.slice(0, h)), run(idx.slice(h))]);
      return;
    }
    idx.forEach((i, j) => {
      out[i] = vectors[j];
      cache[key(kind, inputs[i])] = vectors[j];
    });
    persist();
    done += idx.length;
    onProgress?.(done, inputs.length);
  };
  await Promise.all(chunks.map(run));
  return out;
}

export const encodeTexts = (texts: string[], onProgress?: (d: number, t: number) => void) => encodeBatched("text", texts, 12, onProgress);
export const encodeImages = (svgs: string[], onProgress?: (d: number, t: number) => void) => encodeBatched("image", svgs, 3, onProgress);
