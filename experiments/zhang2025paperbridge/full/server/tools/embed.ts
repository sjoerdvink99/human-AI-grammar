// model_2 translate: embed candidate narratives and papers as numeric vectors.
// No dedicated embedding model is available, so the language model is used as an embedding model:
// it defines a shared set of semantic axes for the batch and places every text on them (0–10).
// If the call fails, a deterministic lexical hashing embedding is used instead.
import { z } from "zod";
import { callModel } from "../model.ts";

export const EMBED_DIM = 16;

const EmbedOut = z.object({
  axes: z.array(z.string()).min(4),
  vectors: z.array(z.array(z.number())),
});

export function normalize(v: number[]): number[] {
  const n = Math.hypot(...v);
  return n === 0 ? v.map(() => 0) : v.map((x) => x / n);
}

export function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i];
  return s; // inputs are normalized
}

const STOP = new Set("a an the of for and or to in on with by from as at is are we our this that into via using towards toward their its".split(" "));
export function lexicalEmbedding(text: string, dim = 64): number[] {
  const v = new Array(dim).fill(0);
  for (const w of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (!w || STOP.has(w)) continue;
    const stem = w.replace(/(ing|ed|es|s)$/, "");
    let h = 2166136261;
    for (const c of stem) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    v[Math.abs(h) % dim] += 1;
  }
  return normalize(v);
}

export interface Embeddings {
  axes: string[];
  method: "model_2" | "lexical-fallback";
  vectors: Map<string, number[]>;
}

/** Embed a set of texts; returns a map text -> normalized vector. */
export async function embedTexts(texts: string[]): Promise<Embeddings> {
  const unique = [...new Set(texts.map((t) => t.trim()).filter(Boolean))];
  try {
    const out = await callModel({
      role: "model_2",
      system:
        "You are an embedding model. You map short research texts to dense numeric vectors. Output JSON only.",
      prompt:
        `Define exactly ${EMBED_DIM} distinct semantic axes (research topics, methods, application areas, ` +
        `contribution types) that best separate the texts below. Then give, for every text in order, a vector of ` +
        `${EMBED_DIM} numbers from 0 to 10 saying how strongly the text relates to each axis.\n\n` +
        `Return {"axes": [${EMBED_DIM} short names], "vectors": [one array of ${EMBED_DIM} numbers per text, same order as the texts]}.\n\n` +
        unique.map((t, i) => `[${i}] ${t}`).join("\n"),
      jsonSchema: {
        type: "object",
        properties: {
          axes: { type: "array", items: { type: "string" } },
          vectors: { type: "array", items: { type: "array", items: { type: "number" } } },
        },
        required: ["axes", "vectors"],
      },
      schema: EmbedOut,
    });
    if (out.vectors.length !== unique.length) throw new Error(`expected ${unique.length} vectors, got ${out.vectors.length}`);
    const vectors = new Map<string, number[]>();
    unique.forEach((t, i) => {
      const v = Array.from({ length: EMBED_DIM }, (_, k) => Math.max(0, Math.min(10, out.vectors[i][k] ?? 0)));
      vectors.set(t, normalize(v));
    });
    return { axes: out.axes.slice(0, EMBED_DIM), method: "model_2", vectors };
  } catch (e) {
    console.warn("[model_2] falling back to lexical embeddings:", (e as Error).message);
    return { axes: [], method: "lexical-fallback", vectors: new Map(unique.map((t) => [t, lexicalEmbedding(t)])) };
  }
}

export function vec(emb: Embeddings, text: string): number[] {
  return emb.vectors.get(text.trim()) ?? lexicalEmbedding(text, emb.method === "model_2" ? EMBED_DIM : 64);
}
