// The single model-provider boundary. Every model step goes through callModel().
// Provider: local Claude Code CLI (`claude -p --output-format json --json-schema`), started without CLAUDECODE.
// To swap providers, re-implement this function; callers only depend on its signature.
import { spawn } from "node:child_process";

export interface ModelCall {
  /** Which model role from the design is calling (model_1, model_2, model_3) — used for logging/config. */
  role: "model_1" | "model_2" | "model_3";
  system: string;
  prompt: string;
  /** JSON schema for structured output. */
  schema: object;
  timeoutMs?: number;
}

const MODEL_BY_ROLE: Record<ModelCall["role"], string | undefined> = {
  model_1: process.env.MODEL_1,
  model_2: process.env.MODEL_2,
  model_3: process.env.MODEL_3,
};

export async function callModel<T>(call: ModelCall): Promise<T> {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--tools",
    "",
    "--json-schema",
    JSON.stringify(call.schema),
    "--system-prompt",
    call.system,
  ];
  const model = MODEL_BY_ROLE[call.role];
  if (model) args.push("--model", model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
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
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(call.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output`);
  }
  if (envelope.is_error) throw new Error(`${call.role}: ${envelope.result ?? "model error"}`);
  let data = envelope.structured_output;
  if (data === undefined && envelope.result) data = extractJson(envelope.result);
  if (data === undefined) throw new Error(`${call.role}: no structured output`);
  console.log(`[${call.role}] ${Date.now() - started} ms`);
  return data as T;
}

function extractJson(text: string): unknown {
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) return undefined;
  try {
    return JSON.parse(m[0]);
  } catch {
    return undefined;
  }
}
