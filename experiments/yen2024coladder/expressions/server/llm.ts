// The single model-provider boundary. Every [model …] step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel (e.g. with an Anthropic SDK call using the same schema).
import { spawn } from "node:child_process";

export interface ModelRequest {
  /** short operation name, used for logs */
  op: string;
  system: string;
  prompt: string;
  /** JSON schema the output must satisfy */
  schema: Record<string, unknown>;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional, e.g. "sonnet"
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--tools",
    "",
    "--system-prompt",
    req.system,
    "--json-schema",
    JSON.stringify(req.schema),
  ];
  if (CLAUDE_MODEL) args.push("--model", CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`model call '${req.op}' timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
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
    child.stdin.end(req.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`model call '${req.op}': unparseable CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`model call '${req.op}' failed: ${envelope.result ?? "unknown error"}`);
  let data = envelope.structured_output;
  if (data === undefined && typeof envelope.result === "string") {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) data = JSON.parse(m[0]);
  }
  if (data === undefined || data === null) throw new Error(`model call '${req.op}' returned no structured output`);
  console.log(`[model] ${req.op} ${Date.now() - started} ms`);
  return data as T;
}
