// The single model-provider boundary. Every [model_n op] goes through callModel().
// Swap the body of callModel() to use another provider (e.g. the Anthropic API).
import { spawn } from "node:child_process";
import type { z } from "zod";

export interface ModelCall<T> {
  role: string; // e.g. "model_1 red generate" — used for logging only
  model: string; // CLI model alias or full name
  system: string;
  prompt: string;
  jsonSchema: object; // passed to the provider for structured output
  validate: z.ZodType<T>; // enforced on every output
  timeoutMs?: number;
}

export class ModelError extends Error {}

function runClaude(args: string[], input: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // must not run as a nested Claude Code session
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { env, cwd: process.env.TMPDIR || "/tmp" });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new ModelError(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ModelError(`could not start claude CLI: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(input);
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new ModelError("no JSON in model output");
  return JSON.parse(body.slice(start));
}

export async function callModel<T>(call: ModelCall<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let a = 0; a < attempts; a++) {
    try {
      const args = [
        "-p",
        "--output-format", "json",
        "--model", call.model,
        "--system-prompt", call.system,
        "--json-schema", JSON.stringify(call.jsonSchema),
        "--tools", "",
        "--no-session-persistence",
      ];
      const raw = await runClaude(args, call.prompt, call.timeoutMs ?? 180_000);
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new ModelError(`model error: ${String(envelope.result).slice(0, 300)}`);
      const payload = envelope.structured_output ?? extractJson(String(envelope.result ?? ""));
      const parsed = call.validate.safeParse(payload);
      if (!parsed.success) throw new ModelError(`invalid output for ${call.role}: ${parsed.error.message.slice(0, 300)}`);
      return parsed.data;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new ModelError(String(lastErr));
}
