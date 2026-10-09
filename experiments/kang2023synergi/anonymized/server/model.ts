// The single model-provider function. Every [model_n …] step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap the body to change provider.
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelRequest {
  /** which design step this call implements, for logs, e.g. "model_1 translate" */
  role: string;
  system: string;
  prompt: string;
  /** JSON Schema for the structured output */
  schema: object;
  timeoutMs?: number;
}

const MODEL = process.env.MODEL || "sonnet";
const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--model", MODEL,
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", req.system,
    "--json-schema", JSON.stringify(req.schema),
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    // run from a neutral directory so the CLI doesn't pick up this project's context
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${req.role}: model call timed out`));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${req.role}: claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });
  let envelope: any;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${req.role}: could not parse CLI output`);
  }
  if (envelope.is_error) throw new Error(`${req.role}: ${envelope.result ?? "model error"}`);
  let out = envelope.structured_output;
  if (out == null && typeof envelope.result === "string") {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) out = JSON.parse(m[0]);
  }
  if (out == null) throw new Error(`${req.role}: no structured output`);
  console.log(`[model] ${req.role} ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return out as T;
}
