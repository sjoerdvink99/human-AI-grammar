// The single model-provider boundary. Every model step in the design goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";
import path from "node:path";
import { z } from "zod";

export type ModelRole = "model_1" | "model_2";

export interface ModelCall<T extends z.ZodTypeAny> {
  role: ModelRole;
  prompt: string;
  schema: T;
  /** Absolute path of the image (r1) to put in the model's context, if any. */
  imagePath?: string | null;
}

const SYSTEM: Record<ModelRole, string> = {
  model_1:
    "You are the AUTHOR model of an image description studio. You look carefully at an image and " +
    "produce precise, grounded structured content about it. Never invent details that are not visible. " +
    "Answer only with the requested structured output.",
  model_2:
    "You are the EVALUATOR model of an image description studio. You design evaluation criteria, judge " +
    "description drafts against the image and the criteria strictly and fairly, and revise drafts. " +
    "Answer only with the requested structured output.",
};

const MODEL: Record<ModelRole, string | undefined> = {
  model_1: process.env.MODEL_1,
  model_2: process.env.MODEL_2,
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 300_000);

export class ModelError extends Error {}

/** Call the model for one operation and return validated structured output. Retries once on invalid output. */
export async function callModel<T extends z.ZodTypeAny>(call: ModelCall<T>): Promise<z.infer<T>> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runClaude(call, attempt > 0 ? String(lastErr) : null);
      const parsed = call.schema.safeParse(raw);
      if (parsed.success) return parsed.data;
      lastErr = new ModelError("Output failed validation: " + parsed.error.message);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new ModelError(String(lastErr));
}

function runClaude<T extends z.ZodTypeAny>(call: ModelCall<T>, previousError: string | null): Promise<unknown> {
  const jsonSchema = z.toJSONSchema(call.schema, { target: "draft-7" });
  let prompt = call.prompt;
  if (call.imagePath) {
    prompt =
      `First use the Read tool to view the image file at: ${call.imagePath}\n` +
      `That image is the subject of this task.\n\n` +
      prompt;
  }
  if (previousError) prompt += `\n\nYour previous answer was rejected: ${previousError.slice(0, 800)}. Fix it.`;

  const args = [
    "-p",
    "--output-format", "json",
    "--json-schema", JSON.stringify(jsonSchema),
    "--append-system-prompt", SYSTEM[call.role],
    "--tools", "Read",
    "--allowedTools", "Read",
  ];
  if (call.imagePath) args.push("--add-dir", path.dirname(call.imagePath));
  const model = MODEL[call.role];
  if (model) args.push("--model", model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new ModelError(`Model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ModelError("Could not start claude CLI: " + e.message));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new ModelError("Model error: " + (envelope.result ?? "unknown")));
        if (envelope.structured_output !== undefined) return resolve(envelope.structured_output);
        resolve(extractJson(String(envelope.result ?? "")));
      } catch {
        reject(new ModelError(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Fallback: pull the first JSON object out of a text answer. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new ModelError("No JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}
