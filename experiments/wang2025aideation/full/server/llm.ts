// The single model-provider function. Every model step (model_1 … model_6) goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, reimplement callModel() with the same signature.
import { spawn } from "node:child_process";

export interface ModelCall {
  /** Role label from the design, e.g. "model_2" — used for logging only. */
  role: string;
  system: string;
  prompt: string;
  /** JSON Schema for structured output. When given, the parsed object is returned in `json`. */
  jsonSchema?: object;
  /** Absolute paths of images the model must look at (vision steps). */
  imagePaths?: string[];
  model?: string;
  timeoutMs?: number;
}

export interface ModelResult {
  text: string;
  json?: unknown;
}

class Semaphore {
  private queue: (() => void)[] = [];
  constructor(private slots: number) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.slots <= 0) await new Promise<void>((r) => this.queue.push(r));
    else this.slots--;
    try {
      return await fn();
    } finally {
      const next = this.queue.shift();
      if (next) next();
      else this.slots++;
    }
  }
}

const limiter = new Semaphore(Number(process.env.MODEL_CONCURRENCY ?? 6));
const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

export function callModel(call: ModelCall): Promise<ModelResult> {
  return limiter.run(() => runClaude(call));
}

function runClaude(call: ModelCall): Promise<ModelResult> {
  const args = ["-p", "--output-format", "json", "--system-prompt", call.system];
  if (call.model) args.push("--model", call.model);
  if (call.jsonSchema) args.push("--json-schema", JSON.stringify(call.jsonSchema));
  let prompt = call.prompt;
  if (call.imagePaths?.length) {
    const dirs = [...new Set(call.imagePaths.map((p) => p.replace(/\/[^/]+$/, "")))];
    args.push("--tools", "Read", "--allowedTools", "Read", "--add-dir", ...dirs);
    prompt += `\n\nUse the Read tool to view these image files first:\n${call.imagePaths.join("\n")}`;
  } else {
    args.push("--tools", "");
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${call.role}: model call timed out`));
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
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`${call.role}: ${env.result ?? "model error"}`));
        resolve({ text: String(env.result ?? ""), json: env.structured_output });
      } catch {
        reject(new Error(`${call.role}: CLI exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    // Prompt via stdin avoids argv length limits.
    child.stdin.end(prompt);
  });
}
