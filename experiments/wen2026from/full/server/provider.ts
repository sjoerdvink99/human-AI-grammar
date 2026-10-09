// The single model-provider seam. Every model step (model_1 … model_6) and the
// language part of tool_2 call callModel(). To swap the provider, change this file only.
import { spawn } from "node:child_process";

export interface ModelCall {
  role: string; // e.g. "model_1 Companion Manager" (used for logs)
  system: string;
  prompt: string;
  schema: object; // JSON Schema for structured output
  model?: string;
  timeoutMs?: number;
}

const DEFAULT_MODEL = process.env.CLAUDE_MODEL || "sonnet";
const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";

export async function callModel<T>(call: ModelCall): Promise<T> {
  const args = [
    "-p",
    "--output-format", "json",
    "--model", call.model || DEFAULT_MODEL,
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", call.system,
    "--json-schema", JSON.stringify(call.schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${call.role}: model call timed out`));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(call.prompt);
  });

  let envelope: any;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output`);
  }
  if (envelope.is_error) throw new Error(`${call.role}: ${envelope.result || envelope.subtype}`);
  let value = envelope.structured_output;
  if (value === undefined && typeof envelope.result === "string") {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) value = JSON.parse(m[0]);
  }
  if (value === undefined) throw new Error(`${call.role}: no structured output`);
  console.log(`[model] ${call.role} ok in ${Date.now() - started} ms`);
  return value as T;
}
