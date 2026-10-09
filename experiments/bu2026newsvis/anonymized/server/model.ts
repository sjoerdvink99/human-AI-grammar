// The single provider boundary. Every model step in the design goes through callModel().
// Swap the body of `runProvider` to use another provider (e.g. an HTTP API).
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

/** Distinct model roles from the design: model_1, model_2, model_3. */
export type ModelRole = "model_1" | "model_2" | "model_3";

const ROLE_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  model_1: {
    model: process.env.MODEL_1 ?? "sonnet",
    system:
      "You are the text and structure model of a data-storytelling tool. You read documents, outlines and data, and you answer ONLY with a single JSON value that matches the requested shape. No prose, no markdown fences.",
  },
  model_2: {
    model: process.env.MODEL_2 ?? "sonnet",
    system:
      "You are an illustration generator. You turn an image prompt into one self-contained SVG illustration (viewBox 0 0 800 600, no external references, no scripts, no text unless asked). Answer ONLY with JSON {\"svg\": \"<svg ...>...</svg>\"}.",
  },
  model_3: {
    model: process.env.MODEL_3 ?? "haiku",
    system:
      "You are a foreground-extraction model for SVG images. You remove backgrounds, frames and decoration and keep the main subject unchanged. Answer ONLY with JSON.",
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);
const workDir = mkdtempSync(join(tmpdir(), "systemx-model-"));

async function runProvider(role: ModelRole, prompt: string): Promise<string> {
  const cfg = ROLE_CONFIG[role];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--model", cfg.model,
    "--system-prompt", cfg.system,
    "--tools", "",
    "--no-session-persistence",
    "--strict-mcp-config",
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: workDir, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${role} timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${role}: ${parsed.result ?? "model error"}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`${role} failed (exit ${code}): ${err || out.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON value out of a model reply (tolerates code fences and leading prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const starts = [body.indexOf("{"), body.indexOf("[")].filter((i) => i >= 0);
    if (!starts.length) throw new Error("no JSON in model output");
    const start = Math.min(...starts);
    const close = body[start] === "{" ? "}" : "]";
    const end = body.lastIndexOf(close);
    return JSON.parse(body.slice(start, end + 1));
  }
}

/**
 * Call a model role with a prompt and validate its JSON reply against a schema.
 * Retries once with the validation error appended when the output is invalid.
 */
export async function callModel<T>(role: ModelRole, prompt: string, schema: z.ZodType<T>): Promise<T> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid: ${lastError}\nAnswer again with valid JSON only.`;
    const raw = await runProvider(role, p);
    try {
      const result = schema.safeParse(extractJson(raw));
      if (result.success) return result.data;
      lastError = result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      lastError = (e as Error).message;
    }
  }
  throw new Error(`${role} returned invalid output: ${lastError}`);
}
