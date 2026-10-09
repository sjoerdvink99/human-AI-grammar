// The single model-provider boundary. Every [model …] step goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`), started with
// CLAUDECODE removed from the environment. Swap the body of `runProvider` to change providers.
import { spawn } from "node:child_process";
import os from "node:os";
import type { z } from "zod";

export interface ModelRole {
  /** e.g. "model_1" (generator) or "model_2" (evaluator) */
  name: string;
  system: string;
  model?: string;
}

const DEFAULT_MODEL = process.env.SYSTEMX_MODEL || "sonnet";
const TIMEOUT_MS = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS || 180_000);

async function runProvider(system: string, prompt: string, model: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format",
    "json",
    "--model",
    model,
    "--system-prompt",
    system,
    "--tools",
    "",
    "--no-session-persistence",
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.SYSTEMX_CLAUDE_BIN || "claude", args, {
      env,
      cwd: os.tmpdir(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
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
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${String(parsed.result).slice(0, 500)}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[{[]/);
  if (start < 0) throw new Error("No JSON found in model output");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call a model role with a prompt and validate its JSON output against a zod schema.
 * Retries once with the validation error appended when the output is invalid.
 */
export async function callModel<T extends z.ZodTypeAny>(
  role: ModelRole,
  prompt: string,
  schema: T,
): Promise<z.infer<T>> {
  const system = `${role.system}\n\nAlways answer with a single JSON object only, no prose and no code fences.`;
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastError}). Return valid JSON matching the requested shape.`;
    const text = await runProvider(system, p, role.model || DEFAULT_MODEL);
    try {
      const result = schema.safeParse(extractJson(text));
      if (result.success) return result.data;
      lastError = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      lastError = (e as Error).message;
    }
    console.warn(`[${role.name}] invalid output (attempt ${attempt + 1}): ${lastError}`);
  }
  throw new Error(`${role.name} returned invalid output: ${lastError}`);
}
