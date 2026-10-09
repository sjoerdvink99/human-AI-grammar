// The single provider boundary. Every model step goes through callModel().
// Swap this function's body to use a different provider (e.g. the Anthropic API).
import { spawn } from "node:child_process";

export interface ModelCall {
  /** Which model role in the design this call implements (model_1, model_2). */
  role: "model_1" | "model_2";
  system: string;
  prompt: string;
  /** JSON Schema for the structured output. */
  schema: object;
}

const MODEL_FOR_ROLE: Record<ModelCall["role"], string> = {
  model_1: process.env.MODEL_1 ?? "sonnet",
  model_2: process.env.MODEL_2 ?? "haiku",
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 120_000);

export async function callModel<T>(call: ModelCall): Promise<T> {
  const args = [
    "-p",
    call.prompt,
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(call.schema),
    "--system-prompt",
    call.system,
    "--tools",
    "",
    "--no-session-persistence",
    "--model",
    MODEL_FOR_ROLE[call.role],
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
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
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  // Fallback: pull a JSON object out of the text result.
  const text = envelope.result ?? "";
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`model returned no JSON: ${text.slice(0, 300)}`);
  return JSON.parse(match[0]) as T;
}
