// The single provider boundary for every model step. Swap this file to change provider.
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment.
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Distinct model roles from the design: model_1 (writer), model_2 (embedder), model_3 (illustrator). */
export type ModelRole = "model_1" | "model_2" | "model_3";

const ROLE_MODEL: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? "sonnet",
  model_2: process.env.MODEL_2 ?? "haiku",
  model_3: process.env.MODEL_3 ?? "sonnet",
};

const ROLE_SYSTEM: Record<ModelRole, string> = {
  model_1:
    "You are a careful research-communication assistant helping a researcher articulate the story of their body of work. You never invent papers. You answer with JSON only.",
  model_2:
    "You are an embedding function. You map texts to numeric vectors on fixed semantic axes. You answer with JSON only.",
  model_3:
    "You are a scientific illustrator who draws clean, minimal, flat vector illustrations as standalone SVG. You answer with JSON only.",
};

const WORKDIR = join(tmpdir(), "system-x-llm");
mkdirSync(WORKDIR, { recursive: true });

export interface CallOptions {
  role: ModelRole;
  prompt: string;
  timeoutMs?: number;
}

/** Raw text completion. */
export async function callModel({ role, prompt, timeoutMs = 240_000 }: CallOptions): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format",
    "json",
    "--model",
    ROLE_MODEL[role],
    "--append-system-prompt",
    ROLE_SYSTEM[role],
    "--disallowedTools",
    "Bash,Edit,Write,Read,WebFetch,WebSearch,Glob,Grep,Task,NotebookEdit",
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: WORKDIR });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`model call (${role}) timed out`));
    }, timeoutMs);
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
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? "unknown"}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON value from a model reply (handles ```json fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error("unterminated JSON in model output");
}

/**
 * Structured call: asks for JSON, validates with `validate`, and retries once with the
 * validation error fed back if the output does not conform.
 */
export async function callModelJson<T>(
  role: ModelRole,
  prompt: string,
  validate: (x: unknown) => T,
  attempts = 2,
): Promise<T> {
  let lastErr: unknown;
  let p = prompt;
  for (let i = 0; i < attempts; i++) {
    const text = await callModel({ role, prompt: p });
    try {
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous answer was invalid (${(e as Error).message}). Return ONLY valid JSON matching the schema.`;
    }
  }
  throw lastErr;
}
