// The single provider boundary. Every model step goes through callModel(); swap the
// body of runClaudeCli() to change provider.
import { spawn } from "node:child_process";
import type { z } from "zod";

export type ModelRole = "model_1" | "model_2";

interface ModelConfig {
  /** Optional --model alias; empty = CLI default. */
  model: string;
  system: string;
  timeoutMs: number;
}

/** model_1: the language model (writing, matching, prompt work). model_2: the illustrator. */
export const MODEL_CONFIGS: Record<ModelRole, ModelConfig> = {
  model_1: {
    model: process.env.MODEL_1 ?? "",
    system:
      "You are a careful assistant inside a story-illustration application. " +
      "Always answer with exactly one JSON object matching the requested shape, no prose, no code fences.",
    timeoutMs: 180_000,
  },
  model_2: {
    model: process.env.MODEL_2 ?? "",
    system:
      "You are an illustrator who works only in hand-written SVG. " +
      "Always answer with exactly one JSON object matching the requested shape, no prose, no code fences.",
    timeoutMs: 300_000,
  },
};

function runClaudeCli(prompt: string, cfg: ModelConfig): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json", "--tools", "", "--no-session-persistence", "--system-prompt", cfg.system];
  if (cfg.model) args.push("--model", cfg.model);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Model call timed out after ${cfg.timeoutMs / 1000}s`));
    }, cfg.timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${err || out}`.slice(0, 800)));
      try {
        const envelope = JSON.parse(out) as { result?: string; is_error?: boolean };
        if (envelope.is_error || typeof envelope.result !== "string") {
          return reject(new Error(`claude returned an error: ${out.slice(0, 500)}`));
        }
        resolve(envelope.result);
      } catch {
        reject(new Error(`Could not parse claude output: ${out.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences / stray text). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model reply contained no JSON object");
  return JSON.parse(candidate.slice(start, end + 1));
}

/**
 * Call a model role with a prompt and validate the JSON reply against a schema.
 * Retries once with the validation error appended when the output is invalid.
 */
export async function callModel<T>(role: ModelRole, prompt: string, schema: z.ZodType<T>, attempts = 2): Promise<T> {
  const cfg = MODEL_CONFIGS[role];
  let lastError = "";
  for (let i = 0; i < attempts; i++) {
    const p = lastError
      ? `${prompt}\n\nYour previous answer was invalid: ${lastError}\nReturn corrected JSON only.`
      : prompt;
    const raw = await runClaudeCli(p, cfg);
    try {
      const parsed = schema.safeParse(extractJson(raw));
      if (parsed.success) return parsed.data;
      lastError = parsed.error.issues.map((x) => `${x.path.join(".")}: ${x.message}`).join("; ");
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  throw new Error(`Model output failed validation: ${lastError}`);
}
