// The single provider boundary. Every model step goes through callModel().
// Current provider: the local Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";
import { z } from "zod";

export type ModelRole = "model_1" | "model_2";

/** Two distinct model roles from the design, with separate configurations. */
export const MODEL_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  model_1: {
    model: process.env.MODEL_1 ?? "sonnet",
    system:
      "You are the WRITER model of a writing assistant. You draft and revise documents and analyse their themes. " +
      "Always answer with a single JSON value exactly matching the requested shape, with no prose and no code fences.",
  },
  model_2: {
    model: process.env.MODEL_2 ?? "haiku",
    system:
      "You are the EDITOR model of a writing assistant. You give suggestions, rewrite short passages and critique writing. " +
      "Always answer with a single JSON value exactly matching the requested shape, with no prose and no code fences.",
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

/** Raw text completion through the CLI. Swap this body to change provider. */
async function complete(role: ModelRole, prompt: string): Promise<string> {
  const cfg = MODEL_CONFIG[role];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json", "--model", cfg.model, "--append-system-prompt", cfg.system, "--tools", ""];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: process.env.MODEL_CWD ?? "/tmp" });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`model ${role} timed out`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`model error: ${env.result ?? "unknown"}`));
        resolve(String(env.result ?? ""));
      } catch {
        reject(new Error("could not parse CLI output: " + out.slice(0, 300)));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON value from model text (tolerates code fences / stray prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const start = body.search(/[[{]/);
    if (start < 0) throw new Error("no JSON in model output");
    const open = body[start];
    const close = open === "{" ? "}" : "]";
    const end = body.lastIndexOf(close);
    return JSON.parse(body.slice(start, end + 1));
  }
}

/**
 * callModel — typed model call: prompt in, schema-validated JSON out.
 * Retries once with the validation error appended when the output does not validate.
 */
export async function callModel<T>(role: ModelRole, prompt: string, schema: z.ZodType<T>): Promise<T> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastErr}). Answer again with valid JSON only.`;
    const text = await complete(role, p);
    try {
      return schema.parse(extractJson(text));
    } catch (e) {
      lastErr = e instanceof Error ? e.message.slice(0, 300) : String(e);
    }
  }
  throw new Error(`model ${role} returned invalid output: ${lastErr}`);
}
