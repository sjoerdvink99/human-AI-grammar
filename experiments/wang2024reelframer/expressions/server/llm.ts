// The single provider function. Every [model …] step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

/** Model roles from the design: model_1 (writer), model_2 (matcher), model_3 (illustrator). */
export type ModelRole = "model_1" | "model_2" | "model_3";

const MODEL_FOR_ROLE: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? "sonnet",
  model_2: process.env.MODEL_2 ?? "haiku",
  model_3: process.env.MODEL_3 ?? "sonnet",
};

export interface CallModelOptions {
  role: ModelRole;
  system: string;
  prompt: string;
  /** JSON schema for structured output; when given, the parsed object is returned. */
  schema?: object;
  timeoutMs?: number;
}

export async function callModel<T = string>(opts: CallModelOptions): Promise<T> {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--model",
    MODEL_FOR_ROLE[opts.role],
    "--tools",
    "",
    "--no-session-persistence",
    "--system-prompt",
    opts.system,
  ];
  if (opts.schema) args.push("--json-schema", JSON.stringify(opts.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: tmpdir() });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`model call timed out (${opts.role})`));
    }, opts.timeoutMs ?? 240_000);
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
    child.stdin.end(opts.prompt);
  });

  let parsed: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`Could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error) throw new Error(`Model error: ${parsed.result ?? "unknown"}`);
  if (opts.schema) {
    if (parsed.structured_output !== undefined) return parsed.structured_output as T;
    // fallback: try to parse JSON out of the text result
    const m = (parsed.result ?? "").match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]) as T;
    throw new Error("Model returned no structured output");
  }
  return (parsed.result ?? "") as T;
}
