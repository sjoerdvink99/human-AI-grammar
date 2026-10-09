// The single provider boundary. Every model step in the app goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace runClaudeCli() with an SDK call that returns parsed JSON.
import { spawn } from "node:child_process";
import os from "node:os";
import { z } from "zod";

/** Distinct model roles from the design: model_1 and model_2 have separate configurations. */
export type ModelRole = "model_1" | "model_2";

const MODEL_CONFIG: Record<ModelRole, { model: string; timeoutMs: number }> = {
  model_1: { model: process.env.MODEL_1 ?? "sonnet", timeoutMs: 240_000 },
  model_2: { model: process.env.MODEL_2 ?? "haiku", timeoutMs: 120_000 },
};

export class ModelError extends Error {}

export async function callModel<T extends z.ZodType>(opts: {
  role: ModelRole;
  system: string;
  prompt: string;
  schema: T;
  /** label for logs */
  step: string;
}): Promise<z.infer<T>> {
  const jsonSchema = z.toJSONSchema(opts.schema, { target: "draft-7", io: "input" });
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    try {
      const raw = await runClaudeCli(opts.role, opts.system, opts.prompt, jsonSchema);
      const parsed = opts.schema.safeParse(raw);
      if (parsed.success) {
        console.log(`[llm] ${opts.step} (${opts.role}) ok in ${Date.now() - started}ms`);
        return parsed.data;
      }
      lastErr = new ModelError(`Invalid model output for ${opts.step}: ${parsed.error.message}`);
    } catch (e) {
      lastErr = e;
    }
    console.warn(`[llm] ${opts.step} attempt ${attempt} failed:`, (lastErr as Error).message);
  }
  throw lastErr instanceof Error ? lastErr : new ModelError(String(lastErr));
}

function runClaudeCli(role: ModelRole, system: string, prompt: string, jsonSchema: unknown): Promise<unknown> {
  const cfg = MODEL_CONFIG[role];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--model", cfg.model,
    "--tools", "",
    "--system-prompt", system,
    "--json-schema", JSON.stringify(jsonSchema),
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: os.tmpdir() });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new ModelError(`Model call timed out after ${cfg.timeoutMs / 1000}s`));
    }, cfg.timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ModelError(`Could not start claude CLI: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new ModelError(`Model error: ${envelope.result ?? "unknown"}`));
        if (envelope.structured_output !== undefined) return resolve(envelope.structured_output);
        return resolve(extractJson(String(envelope.result ?? "")));
      } catch (e) {
        reject(new ModelError(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  return JSON.parse(start >= 0 ? body.slice(start) : body);
}
