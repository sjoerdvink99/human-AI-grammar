// The single provider boundary. Every model step (model_1, model_2) goes through callModel().
// Swap the body of this function to change provider (e.g. Anthropic API) without touching callers.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import type { z } from "zod";

export type ModelRole = "model_1" | "model_2";

export interface ModelCall<T> {
  role: ModelRole;
  system: string;
  prompt: string;
  /** JSON Schema handed to the provider for structured output. */
  jsonSchema: object;
  /** Zod schema used to validate what comes back. */
  validate: z.ZodType<T>;
}

const MODEL_BY_ROLE: Record<ModelRole, string | undefined> = {
  model_1: process.env.MODEL_1 || undefined, // generation; CLI default model if unset
  model_2: process.env.MODEL_2 || undefined, // translation into vectors
};
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const args = [
    "-p",
    "--output-format", "json",
    "--tools", "",
    "--system-prompt", call.system,
    "--json-schema", JSON.stringify(call.jsonSchema),
  ];
  const model = MODEL_BY_ROLE[call.role];
  if (model) args.push("--model", model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { env, cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Model call timed out")); }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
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
    throw new Error("Could not parse CLI output");
  }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 300)}`);
  let data = envelope.structured_output;
  if (data === undefined && typeof envelope.result === "string") {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) data = JSON.parse(m[0]);
  }
  const parsed = call.validate.safeParse(data);
  if (!parsed.success) throw new Error(`Model output failed validation: ${parsed.error.issues[0]?.message}`);
  return parsed.data;
}
