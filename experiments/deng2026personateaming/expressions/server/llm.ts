// The single model-provider function. Swap the body of `callModel` to change provider.
import { spawn } from "node:child_process";

export type ModelRole = "mutator" | "judge" | "target" | "assistant";

export interface ModelRequest {
  system: string;
  prompt: string;
  /** JSON schema for structured output. Omit for free text. */
  schema?: object;
}

export interface ModelResult {
  text: string;
  structured?: unknown;
}

const ROLE_MODEL_ENV: Record<ModelRole, string> = {
  mutator: "MODEL_MUTATOR", // model_1
  judge: "MODEL_JUDGE", // model_2
  target: "MODEL_TARGET", // model_3
  assistant: "MODEL_ASSISTANT", // model_4
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

export class ModelError extends Error {}

export async function callModel(role: ModelRole, req: ModelRequest): Promise<ModelResult> {
  const args = [
    "-p",
    req.prompt,
    "--output-format",
    "json",
    "--tools",
    "",
    "--no-session-persistence",
    "--system-prompt",
    req.system,
  ];
  const model = process.env[ROLE_MODEL_ENV[role]] ?? process.env.MODEL_DEFAULT;
  if (model) args.push("--model", model);
  if (req.schema) args.push("--json-schema", JSON.stringify(req.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new ModelError(`Model call (${role}) timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ModelError(`Could not start claude CLI: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let parsed: any;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new ModelError(`Unparseable CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error) throw new ModelError(`Model error (${role}): ${String(parsed.result ?? parsed.subtype).slice(0, 500)}`);
  const text = typeof parsed.result === "string" ? parsed.result : "";
  let structured = parsed.structured_output;
  if (req.schema && structured === undefined) {
    try {
      structured = JSON.parse(text);
    } catch {
      throw new ModelError(`Model (${role}) did not return structured output: ${text.slice(0, 300)}`);
    }
  }
  return { text, structured };
}
