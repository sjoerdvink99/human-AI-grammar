// The single model-provider function. Every model step (model_1 language model, model_2 embedding
// model, model_3 image model) goes through callModel(). To swap providers, change only this file.
import { spawn } from "node:child_process";
import { z } from "zod";

export type ModelRole = "model_1" | "model_2" | "model_3";

export interface ModelCall<T> {
  role: ModelRole;
  system: string;
  prompt: string;
  /** JSON schema handed to the provider for structured output */
  jsonSchema: Record<string, unknown>;
  /** zod schema the output is validated against */
  schema: z.ZodType<T>;
  timeoutMs?: number;
}

const MODEL_BY_ROLE: Record<ModelRole, string | undefined> = {
  model_1: process.env.MODEL_1 ?? process.env.CLAUDE_MODEL ?? "sonnet",
  model_2: process.env.MODEL_2 ?? "haiku",
  model_3: process.env.MODEL_3 ?? process.env.CLAUDE_MODEL ?? "sonnet",
};

function runClaude(args: string[], input: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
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
    child.stdin.write(input);
    child.stdin.end();
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf("}"), body.lastIndexOf("]")) + 1));
}

/** Call the model provider (Claude Code CLI) and return validated structured output. Retries once. */
export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--tools",
    "",
    "--no-session-persistence",
    "--system-prompt",
    call.system,
    "--json-schema",
    JSON.stringify(call.jsonSchema),
  ];
  const model = MODEL_BY_ROLE[call.role];
  if (model) args.push("--model", model);

  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runClaude(args, call.prompt, call.timeoutMs ?? 240_000);
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new Error(`model error: ${envelope.result ?? envelope.subtype}`);
      const data = envelope.structured_output ?? extractJson(String(envelope.result ?? ""));
      return call.schema.parse(data);
    } catch (e) {
      lastErr = e;
      console.warn(`[${call.role}] attempt ${attempt + 1} failed:`, (e as Error).message);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
