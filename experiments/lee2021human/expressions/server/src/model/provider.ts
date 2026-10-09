// The single model-provider function. Every [model …] step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap the body of callModel() to use
// another provider (e.g. an HTTP API); callers only depend on the signature.
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelRequest {
  /** Name of the operation, for logs. */
  operation: string;
  system: string;
  prompt: string;
  timeoutMs?: number;
}

export interface ModelResponse {
  text: string;
  json: unknown;
  durationMs: number;
}

export async function callModel(req: ModelRequest): Promise<ModelResponse> {
  const started = Date.now();
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json", "--tools", "", "--system-prompt", req.system];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  const bin = process.env.CLAUDE_BIN || "claude";

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(bin, args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${req.operation}: model call timed out`));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`${req.operation}: could not start '${bin}': ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${req.operation}: claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });

  let envelope: { result?: string; is_error?: boolean; subtype?: string };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${req.operation}: unexpected CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error || typeof envelope.result !== "string") {
    throw new Error(`${req.operation}: model error (${envelope.subtype ?? "unknown"}): ${String(envelope.result).slice(0, 300)}`);
  }
  const text = envelope.result;
  const durationMs = Date.now() - started;
  console.log(`[model] ${req.operation} finished in ${(durationMs / 1000).toFixed(1)}s`);
  return { text, json: extractJson(text, req.operation), durationMs };
}

export function extractJson(text: string, operation = "model"): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error(`${operation}: model did not return JSON`);
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch (e) {
    throw new Error(`${operation}: model returned invalid JSON (${(e as Error).message})`);
  }
}
