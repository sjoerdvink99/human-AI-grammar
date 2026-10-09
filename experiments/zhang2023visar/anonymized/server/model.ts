// The single swap point for the model provider. Every [model …] step calls callModel().
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface ModelRequest {
  /** model role, e.g. "generator", "critic", "editor" — distinct system prompts per role */
  system: string;
  prompt: string;
  /** JSON Schema for the structured output */
  schema: object;
}

const WORKDIR = mkdtempSync(join(tmpdir(), "system-x-"));
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

export async function callModel<T>(req: ModelRequest): Promise<T> {
  if (process.env.MODEL_PROVIDER === "mock") return mockModel(req) as T;
  return claudeCli<T>(req);
}

function claudeCli<T>({ system, prompt, schema }: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format",
    "json",
    "--tools",
    "",
    "--system-prompt",
    system,
    "--json-schema",
    JSON.stringify(schema),
  ];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: WORKDIR, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("model call timed out"));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`model error: ${env.result ?? env.subtype}`));
        const value = env.structured_output ?? extractJson(env.result);
        resolve(value as T);
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

function extractJson(text: string): unknown {
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("no JSON in model output");
  return JSON.parse(m[0]);
}

/** Offline provider for tests and demos (MODEL_PROVIDER=mock). */
function mockModel({ schema, prompt }: ModelRequest): unknown {
  const props = (schema as { properties: Record<string, { type: string }> }).properties;
  const out: Record<string, unknown> = {};
  const seed = prompt.length % 7;
  for (const [k, v] of Object.entries(props)) {
    out[k] = v.type === "array" ? [1, 2, 3, 4].map((i) => `Mock ${k} ${i + seed}`) : `Mock ${k} for: ${prompt.slice(-60)}`;
  }
  return out;
}
