// The single model-provider function. Every model step (model_1, model_2, model_3)
// goes through callModel(). To swap provider, replace the body of this function.
import { spawn } from "node:child_process";

export interface ModelCall {
  /** Role-specific system prompt (distinct per model_n role). */
  system: string;
  /** User prompt, built only from the representations in the preceding state. */
  prompt: string;
  /** JSON Schema for structured output. Omit for plain text. */
  schema?: object;
  /** Model alias, e.g. "haiku" | "sonnet" | "opus". */
  model?: string;
  timeoutMs?: number;
}

export interface ModelResult<T> {
  text: string;
  data: T | null;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";

export async function callModel<T = unknown>(call: ModelCall): Promise<ModelResult<T>> {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--tools",
    "",
    "--no-session-persistence",
    "--system-prompt",
    call.system,
  ];
  if (call.model) args.push("--model", call.model);
  if (call.schema) args.push("--json-schema", JSON.stringify(call.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("model call timed out"));
    }, call.timeoutMs ?? 180_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(call.prompt);
  });

  let parsed: { result?: string; structured_output?: T; is_error?: boolean };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`unparseable CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error) throw new Error(`model error: ${parsed.result ?? "unknown"}`);
  const text = parsed.result ?? "";
  let data: T | null = parsed.structured_output ?? null;
  if (call.schema && data === null) {
    try {
      data = JSON.parse(text) as T;
    } catch {
      data = null;
    }
  }
  return { text, data };
}
