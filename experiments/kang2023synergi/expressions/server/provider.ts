// The single model-provider boundary. Every model step goes through complete() or embed().
// Current provider: the local Claude Code CLI (`claude -p --output-format json`), with CLAUDECODE removed.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { diskCache } from "./cache.ts";

export interface CompleteOptions {
  system?: string;
  model?: string; // e.g. "sonnet", "haiku"
  timeoutMs?: number;
}

export async function complete(prompt: string, opts: CompleteOptions = {}): Promise<string> {
  return claudeCli(prompt, opts);
}

function claudeCli(prompt: string, opts: CompleteOptions): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json"];
  const model = opts.model ?? process.env.CLAUDE_MODEL;
  if (model) args.push("--model", model);
  if (opts.system) args.push("--append-system-prompt", opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("claude CLI timed out"));
    }, opts.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`claude CLI error: ${parsed.result ?? out.slice(0, 300)}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${err.slice(0, 400) || out.slice(0, 400)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON value from a model answer (tolerates ```json fences and prose). */
export function parseJson<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  const open = body[start];
  const close = open === "[" ? "]" : "}";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1)) as T;
}

export async function completeJson<T>(
  prompt: string,
  validate: (v: unknown) => v is T,
  opts: CompleteOptions = {},
  retries = 1,
): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const v = parseJson<unknown>(await complete(prompt, opts));
      if (validate(v)) return v;
      lastErr = new Error("model output failed validation");
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------------------
// Embeddings. The CLI has no embedding endpoint, so the model translates each text into weighted
// concepts and code hashes them into a fixed-size unit vector. Replace embedTexts() to swap in a
// real embedding model; callers only depend on `embed(texts) -> number[][]`.
// ---------------------------------------------------------------------------
export const EMBED_DIM = 512;
const EMBED_BATCH = 40;
const EMBED_CONCURRENCY = 4;

type ConceptAnswer = { i: number; c: [string, number][] }[];

function isConceptAnswer(v: unknown): v is ConceptAnswer {
  return (
    Array.isArray(v) &&
    v.every((x) => x && typeof x.i === "number" && Array.isArray(x.c) && x.c.every((p: unknown) => Array.isArray(p) && typeof p[0] === "string"))
  );
}

const EMBED_PROMPT = (items: string[]) => `You convert short scholarly texts into concept vectors.
For each numbered text, list 4-8 concepts that capture WHAT it is about (research topics, methods, tasks, findings),
each 1-3 words, lowercase, singular, generic enough to be shared across related texts (prefer "retrieval augmentation"
over paper-specific names). Give each a weight between 0.1 and 1.
Return ONLY JSON: [{"i": <number>, "c": [["concept", weight], ...]}, ...] with one entry per text.

${items.map((t, i) => `${i}. ${t.replace(/\s+/g, " ").slice(0, 500)}`).join("\n")}`;

function hashIndex(s: string): [number, number] {
  const h = createHash("md5").update(s).digest();
  return [h.readUInt32LE(0) % EMBED_DIM, h[4] & 1 ? 1 : -1];
}

const STOP = new Set(["of", "the", "and", "for", "in", "on", "a", "an", "to", "with", "based", "using"]);

export function conceptsToVector(concepts: [string, number][]): number[] {
  const v = new Array(EMBED_DIM).fill(0);
  const add = (s: string, w: number) => {
    const [i, sign] = hashIndex(s);
    v[i] += sign * w;
  };
  for (const [raw, w0] of concepts) {
    const c = raw.toLowerCase().trim();
    const w = Math.max(0.05, Math.min(1, Number(w0) || 0.5));
    add("p:" + c, w);
    for (const tok of c.split(/[^a-z0-9]+/)) if (tok && !STOP.has(tok)) add("t:" + tok.replace(/s$/, ""), w * 0.5);
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

async function embedBatch(texts: string[]): Promise<number[][]> {
  const ans = await completeJson(EMBED_PROMPT(texts), isConceptAnswer, { model: process.env.EMBED_MODEL ?? "haiku" }, 2);
  const byIdx = new Map(ans.map((a) => [a.i, a.c]));
  return texts.map((_, i) => conceptsToVector(byIdx.get(i) ?? []));
}

export async function embed(texts: string[], onProgress?: (done: number, total: number) => void): Promise<number[][]> {
  const key = (t: string) => "emb:" + createHash("sha1").update(t).digest("hex");
  const out: (number[] | undefined)[] = texts.map((t) => diskCache.get<number[]>(key(t)));
  const missing = texts.map((t, i) => (out[i] ? -1 : i)).filter((i) => i >= 0);
  const batches: number[][] = [];
  for (let i = 0; i < missing.length; i += EMBED_BATCH) batches.push(missing.slice(i, i + EMBED_BATCH));
  let done = texts.length - missing.length;
  onProgress?.(done, texts.length);
  let next = 0;
  async function worker() {
    while (next < batches.length) {
      const b = batches[next++];
      const vecs = await embedBatch(b.map((i) => texts[i]));
      b.forEach((idx, j) => {
        out[idx] = vecs[j];
        diskCache.set(key(texts[idx]), vecs[j]);
      });
      done += b.length;
      onProgress?.(done, texts.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(EMBED_CONCURRENCY, batches.length) }, worker));
  return out as number[][];
}

export function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
