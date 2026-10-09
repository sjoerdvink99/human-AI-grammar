/**
 * The single model-provider boundary. Every model step (model_1 generate,
 * model_2 translate) goes through `callModel`. Swap the provider here.
 *
 * Default provider: local Claude Code CLI
 *   claude -p --output-format json --tools "" --model <m> --system-prompt <s>
 * started with CLAUDECODE removed from the environment.
 */
import { spawn } from "node:child_process";

export type ModelRole = "model_1" | "model_2";

export interface ModelCall {
  role: ModelRole;
  system: string;
  prompt: string;
  timeoutMs?: number;
}

const MODELS: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? "sonnet",
  model_2: process.env.MODEL_2 ?? "haiku",
};
const PROVIDER = process.env.MODEL_PROVIDER ?? "claude-cli";
const MAX_CONCURRENCY = Number(process.env.MODEL_CONCURRENCY ?? 4);

let active = 0;
const queue: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENCY) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

export function providerInfo() {
  return { provider: PROVIDER, models: MODELS, concurrency: MAX_CONCURRENCY };
}

/** Send one prompt to the model playing `role`; resolves with the text reply. */
export async function callModel(call: ModelCall): Promise<string> {
  if (PROVIDER !== "claude-cli") throw new Error(`Unknown MODEL_PROVIDER ${PROVIDER}`);
  return withSlot(() => claudeCli(call));
}

function claudeCli({ role, system, prompt, timeoutMs = 240_000 }: ModelCall): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ["-p", "--output-format", "json", "--tools", "", "--model", MODELS[role], "--system-prompt", system];
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"], cwd: process.cwd() });
    let out = "", err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${role} call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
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
        reject(new Error(`${role}: claude exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extracts and parses the first JSON object in a reply; retries once on malformed output. */
export async function callModelJSON<T>(call: ModelCall, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel(attempt === 0 ? call : { ...call, prompt: call.prompt + "\n\nReturn ONLY valid JSON, no prose." });
    try {
      const s = text.indexOf("{"), e = text.lastIndexOf("}");
      if (s < 0 || e < s) throw new Error("no JSON object in reply");
      return validate(JSON.parse(text.slice(s, e + 1)));
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
