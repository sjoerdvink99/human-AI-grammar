// The single provider boundary: every model step goes through callModel().
// The current provider is the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, re-implement this function; callers only depend on its signature.
import { spawn } from "node:child_process";

export interface ModelCall {
  /** Which model role in the design (model_1 = image generator, model_2 = embedder). */
  role: "model_1" | "model_2";
  system: string;
  prompt: string;
  /** JSON schema for structured output. */
  schema: object;
  timeoutMs?: number;
}

const MODEL_BY_ROLE: Record<ModelCall["role"], string> = {
  model_1: process.env.MODEL_1 ?? "haiku",
  model_2: process.env.MODEL_2 ?? "haiku",
};

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

export async function callModel<T>(call: ModelCall): Promise<T> {
  await acquire();
  try {
    return await runClaude<T>(call);
  } finally {
    release();
  }
}

function runClaude<T>(call: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--model", MODEL_BY_ROLE[call.role],
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", call.system,
    "--json-schema", JSON.stringify(call.schema),
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${call.role} timed out`));
    }, call.timeoutMs ?? 180_000);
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
        if (parsed.is_error) return reject(new Error(`${call.role}: ${parsed.result ?? "model error"}`));
        if (parsed.structured_output !== undefined) return resolve(parsed.structured_output as T);
        const text: string = parsed.result ?? "";
        const m = text.match(/\{[\s\S]*\}/);
        if (!m) return reject(new Error(`${call.role}: no JSON in output`));
        resolve(JSON.parse(m[0]) as T);
      } catch (e) {
        reject(new Error(`${call.role} failed (exit ${code}): ${err.slice(0, 400) || out.slice(0, 400) || String(e)}`));
      }
    });
    child.stdin.end(call.prompt);
  });
}
