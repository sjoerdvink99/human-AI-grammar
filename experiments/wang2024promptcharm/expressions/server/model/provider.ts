// The single model-provider function. Every model step (model_1, model_2, model_3) goes through
// callModel(); swap this implementation to change provider (e.g. an HTTP API or a local diffusion server).
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export type ModelRole = "model_1" | "model_2" | "model_3";

export interface ModelCall<T> {
  role: ModelRole;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  timeoutMs?: number;
}

/** Optional per-role model override, e.g. MODEL_2=sonnet. Unset → CLI default. */
function modelFor(role: ModelRole): string | undefined {
  return process.env[role.toUpperCase()] || process.env.CLAUDE_MODEL || undefined;
}

// An empty working directory so the CLI does not pick up project files or CLAUDE.md.
const SANDBOX_DIR = mkdtempSync(join(tmpdir(), "system-x-model-"));

export class ModelError extends Error {}

export async function callModel<T>({ role, system, prompt, schema, timeoutMs = 240_000 }: ModelCall<T>): Promise<T> {
  const jsonSchema: Record<string, unknown> = z.toJSONSchema(schema);
  delete jsonSchema.$schema; // the CLI's validator does not resolve the 2020-12 meta-schema URI
  const args = [
    "-p",
    "--output-format", "json",
    "--no-session-persistence",
    "--tools", "",
    "--system-prompt", system,
    "--json-schema", JSON.stringify(jsonSchema),
  ];
  const model = modelFor(role);
  if (model) args.push("--model", model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { cwd: SANDBOX_DIR, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new ModelError(`${role} timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(new ModelError(`could not start claude CLI: ${e.message}`)); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude CLI exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt); // the user prompt goes via stdin (avoids argv length limits)
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ModelError(`unparseable CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new ModelError(`model error: ${String(envelope.result).slice(0, 300)}`);
  let payload = envelope.structured_output;
  if (payload === undefined && typeof envelope.result === "string") {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    payload = m ? JSON.parse(m[0]) : undefined;
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new ModelError(`${role} returned invalid output: ${parsed.error.message.slice(0, 400)}`);
  return parsed.data;
}
