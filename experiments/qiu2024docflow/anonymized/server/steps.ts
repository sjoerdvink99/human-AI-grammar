// Model operations of the design. One prompt per operation.
//   model_1 translate : text -> vector   (embedTexts with role "model_1")
//   model_2 translate : phrase -> vector (embedTexts with role "model_2")
//   model_2 extract   : document -> short phrase (extractPhrases)
import crypto from "node:crypto";
import { callModel, parseJsonObject, pool } from "./model.ts";

export type ModelRole = "model_1" | "model_2";

export interface EmbedConfig {
  axes: string[];
  batchSize: number;
  model: string;
}

const SYSTEM: Record<ModelRole | "extract", string> = {
  model_1:
    "You are model_1, a text embedding model. You map each input text to a vector of scores on given semantic axes. " +
    "You answer with a single JSON object and nothing else.",
  model_2:
    "You are model_2, an aspect embedding model. You map short extracted phrases to a vector of scores on given semantic axes, " +
    "focusing on what the phrase is about rather than its tone. You answer with a single JSON object and nothing else.",
  extract:
    "You are model_2, an information extractor. For each document you write one short phrase that answers the user's extraction instruction, " +
    "using the document's own wording where possible. You answer with a single JSON object and nothing else.",
};

const MAX_CHARS = 700;
const clip = (t: string) => (t.length > MAX_CHARS ? t.slice(0, MAX_CHARS) + "…" : t);

// Server-side cache: identical (role, model, axes, text) is the same information carried forward
// (e.g. r4 -> r8 in process 2 reuses the vectors computed in process 1).
const cache = new Map<string, number[]>();
const key = (role: ModelRole, cfg: EmbedConfig, text: string) =>
  crypto.createHash("sha1").update(JSON.stringify([role, cfg.model, cfg.axes, text])).digest("hex");

function embedPrompt(role: ModelRole, axes: string[], texts: string[]): string {
  const axisList = axes.map((a, i) => `${i}. ${a}`).join("\n");
  const textList = texts.map((t, i) => `[${i}] ${clip(t).replace(/\s+/g, " ")}`).join("\n");
  return [
    `Score every ${role === "model_2" ? "phrase" : "text"} on each of these ${axes.length} semantic axes, from 0 (not at all) to 9 (strongly):`,
    axisList,
    "",
    `${role === "model_2" ? "Phrases" : "Texts"}:`,
    textList,
    "",
    `Return JSON: {"vectors": [[s0, s1, ..., s${axes.length - 1}], ...]} with exactly ${texts.length} vectors in input order, ` +
      `each with exactly ${axes.length} integers from 0 to 9.`,
  ].join("\n");
}

function validateVectors(raw: unknown, n: number, d: number): number[][] {
  const vs = (raw as { vectors?: unknown })?.vectors;
  if (!Array.isArray(vs) || vs.length !== n) throw new Error(`expected ${n} vectors`);
  return vs.map((v) => {
    if (!Array.isArray(v) || v.length !== d) throw new Error(`expected vectors of length ${d}`);
    return v.map((x) => {
      const num = Number(x);
      if (!Number.isFinite(num)) throw new Error("non-numeric score");
      return Math.max(0, Math.min(9, num)) / 9;
    });
  });
}

async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}

export async function embedTexts(role: ModelRole, texts: string[], cfg: EmbedConfig): Promise<number[][]> {
  if (!cfg.axes.length) throw new Error("embedding config needs at least one axis");
  const out: (number[] | undefined)[] = texts.map((t) => cache.get(key(role, cfg, t)));
  const missing = [...new Set(texts.filter((_, i) => !out[i]))];
  const batches: string[][] = [];
  const size = Math.max(1, Math.min(50, cfg.batchSize || 20));
  for (let i = 0; i < missing.length; i += size) batches.push(missing.slice(i, i + size));

  await pool(batches, 4, async (batch) => {
    const vectors = await withRetry(async () => {
      const reply = await callModel(embedPrompt(role, cfg.axes, batch), { system: SYSTEM[role], model: cfg.model });
      return validateVectors(parseJsonObject(reply), batch.length, cfg.axes.length);
    });
    batch.forEach((t, i) => cache.set(key(role, cfg, t), vectors[i]));
  });

  return texts.map((t, i) => out[i] ?? cache.get(key(role, cfg, t))!);
}

export interface ExtractConfig {
  instruction: string;
  maxWords: number;
  model: string;
}

export async function extractPhrases(texts: string[], cfg: ExtractConfig): Promise<string[]> {
  const maxWords = Math.max(1, Math.min(20, cfg.maxWords || 6));
  const batches: { start: number; items: string[] }[] = [];
  for (let i = 0; i < texts.length; i += 20) batches.push({ start: i, items: texts.slice(i, i + 20) });
  const out: string[] = new Array(texts.length);

  await pool(batches, 4, async ({ start, items }) => {
    const prompt = [
      `Extraction instruction: ${cfg.instruction || "What is the main topic of the document?"}`,
      `Write at most ${maxWords} words per document. If the document has nothing relevant, write "none".`,
      "",
      "Documents:",
      items.map((t, i) => `[${i}] ${clip(t).replace(/\s+/g, " ")}`).join("\n"),
      "",
      `Return JSON: {"extractions": ["...", ...]} with exactly ${items.length} strings in input order.`,
    ].join("\n");
    const phrases = await withRetry(async () => {
      const raw = parseJsonObject(await callModel(prompt, { system: SYSTEM.extract, model: cfg.model })) as {
        extractions?: unknown;
      };
      if (!Array.isArray(raw.extractions) || raw.extractions.length !== items.length)
        throw new Error(`expected ${items.length} extractions`);
      return raw.extractions.map((x) => String(x ?? "").trim() || "none");
    });
    // enforce the word limit where the representation is produced, not only in the prompt
    phrases.forEach((p, i) => (out[start + i] = p.split(/\s+/).slice(0, maxWords).join(" ")));
  });
  return out;
}
