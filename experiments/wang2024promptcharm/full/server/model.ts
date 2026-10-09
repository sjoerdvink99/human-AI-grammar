// The single provider boundary: every model step (model_1, model_2, model_3) goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, reimplement this function; callers only depend on (system, prompt) -> text.
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelRequest {
  /** model role, used only for logging (model_1, model_2, model_3) */
  role: string;
  system: string;
  prompt: string;
  timeoutMs?: number;
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 3);
let running = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (running < MAX_CONCURRENT) {
    running++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function callModel(req: ModelRequest): Promise<string> {
  await acquire();
  const started = Date.now();
  try {
    return await runClaude(req);
  } finally {
    release();
    console.log(`[${req.role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  }
}

function runClaude({ system, prompt, timeoutMs = 240_000 }: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", system,
  ];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: os.tmpdir() });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("model call timed out"));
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
        if (parsed.is_error || typeof parsed.result !== "string") {
          return reject(new Error(`model error: ${parsed.result ?? parsed.subtype ?? "unknown"}`));
        }
        resolve(parsed.result);
      } catch {
        reject(new Error(`claude exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from model text (tolerates code fences). */
export function parseJsonObject<T = unknown>(text: string): T {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("model output contained no JSON object");
  return JSON.parse(body.slice(start, end + 1)) as T;
}
