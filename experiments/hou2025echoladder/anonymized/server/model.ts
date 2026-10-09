import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { z } from "zod";

/**
 * The single provider boundary. Every model step in the design goes through callModel().
 * The current provider shells out to the local Claude Code CLI:
 *   claude -p --output-format json --model <m>   (prompt on stdin, CLAUDECODE removed from env)
 * Images are passed as absolute file paths and the CLI is allowed to use its Read tool to view them.
 * To swap providers, replace runClaude() — callers only see (role, prompt, images, schema) → typed value.
 */

export type ModelRole = "model_1" | "model_3";

const MODEL_FOR_ROLE: Record<ModelRole, string> = {
  // model_1: multimodal model — labels assets, generates and reviews proposals, writes search queries.
  model_1: process.env.MODEL_1 ?? "sonnet",
  // model_3: matcher — picks the best asset label for a query.
  model_3: process.env.MODEL_3 ?? "haiku",
};

const WORK_DIR = path.resolve("data/tmp");
mkdirSync(WORK_DIR, { recursive: true });

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 300_000);

function runClaude(prompt: string, model: string, allowRead: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ["-p", "--output-format", "json", "--model", model];
    if (allowRead) args.push("--allowedTools", "Read");
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: WORK_DIR, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`claude error: ${String(env.result).slice(0, 500)}`));
        resolve(String(env.result ?? ""));
      } catch {
        reject(new Error(`could not parse CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object/array out of a model reply (tolerates prose and ``` fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model reply");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0, inStr = false, escp = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) {
      if (escp) escp = false;
      else if (c === "\\") escp = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error("unterminated JSON in model reply");
}

export async function callModel<T>(opts: {
  role: ModelRole;
  prompt: string;
  schema: z.ZodType<T>;
  images?: string[]; // absolute PNG paths
  retries?: number;
}): Promise<T> {
  const { role, schema, images = [], retries = 1 } = opts;
  let prompt = opts.prompt;
  if (images.length)
    prompt =
      `First use the Read tool to view ${images.length === 1 ? "this image" : "these images"}:\n` +
      images.map((p, i) => `  image ${i + 1}: ${p}`).join("\n") +
      `\n\n${prompt}`;
  prompt += `\n\nReply with ONLY the JSON value, no prose and no code fences.`;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const text = await runClaude(prompt, MODEL_FOR_ROLE[role], images.length > 0);
      const parsed = schema.safeParse(extractJson(text));
      if (parsed.success) return parsed.data;
      lastErr = new Error(`invalid model output: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      prompt += `\n\nYour previous reply was invalid (${(lastErr as Error).message}). Fix it.`;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
