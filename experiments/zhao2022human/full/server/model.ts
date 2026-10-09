// The single model provider. Every model step (model_1, model_2, model_3) calls callModel().
// Swap the body of callModel() to change provider (e.g. the Anthropic SDK once an API key exists).
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { CACHE_DIR } from "./paths.ts";

export interface ModelRequest {
  /** Claude model alias or id, e.g. "sonnet", "haiku", "opus". */
  model: string;
  prompt: string;
  /** Absolute paths of images the model must look at (read through the Read tool). */
  images?: string[];
  /** Used only for logs. */
  role: string;
}

const TIMEOUT_MS = 5 * 60 * 1000;

function runClaude(req: ModelRequest): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const imageDirs = [...new Set((req.images ?? []).map((p) => path.dirname(p)))];
    const args = ["-p", req.prompt, "--output-format", "json", "--model", req.model, "--allowedTools", "Read"];
    for (const d of imageDirs) args.push("--add-dir", d);
    const child = spawn("claude", args, { env, cwd: imageDirs[0] ?? process.cwd(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${req.role}: claude CLI timed out`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`${req.role}: claude exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`${req.role}: ${envelope.result}`));
        resolve(String(envelope.result ?? ""));
      } catch (e) {
        reject(new Error(`${req.role}: could not parse CLI output: ${out.slice(0, 400)}`));
      }
    });
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("no JSON object in model reply");
  return JSON.parse(body.slice(start, end + 1));
}

function cacheKey(req: ModelRequest): string {
  const h = createHash("sha256");
  h.update(req.model + "\n" + req.prompt);
  for (const img of req.images ?? []) h.update(fs.readFileSync(img));
  return h.digest("hex").slice(0, 32);
}

/**
 * Call the model and validate its JSON reply against a schema.
 * Retries once on invalid output; caches valid replies on disk so reruns are cheap.
 */
export async function callModel<T>(req: ModelRequest, schema: z.ZodType<T>, validate?: (v: T) => string | null): Promise<T> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  const key = cacheKey(req);
  const file = path.join(CACHE_DIR, key + ".json");
  if (fs.existsSync(file)) {
    const parsed = schema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
    if (parsed.success && !validate?.(parsed.data)) return parsed.data;
  }
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? req.prompt : `${req.prompt}\n\nYour previous reply was invalid (${lastError}). Reply with valid JSON only.`;
    const text = await runClaude({ ...req, prompt });
    try {
      const parsed = schema.safeParse(extractJson(text));
      if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
      const problem = validate?.(parsed.data);
      if (problem) throw new Error(problem);
      fs.writeFileSync(file, JSON.stringify(parsed.data));
      return parsed.data;
    } catch (e) {
      lastError = (e as Error).message.slice(0, 300);
      console.warn(`[${req.role}] invalid output (attempt ${attempt + 1}): ${lastError}`);
    }
  }
  throw new Error(`${req.role}: model output failed validation: ${lastError}`);
}

/** Run async jobs with bounded concurrency. */
export async function mapLimit<A, B>(items: A[], limit: number, fn: (a: A, i: number) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}
