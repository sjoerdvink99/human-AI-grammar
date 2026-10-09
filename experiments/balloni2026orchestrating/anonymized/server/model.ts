// The single provider boundary. Every model step in the design goes through callModel().
// Swap the body of runClaudeCli() for an API client to change provider.
import { spawn } from "node:child_process";
import type { ZodType } from "zod";
import { zodToJsonSchema } from "./schema.js";

export type ModelRole = "model_1" | "model_2" | "model_3" | "model_4" | "model_5";

/** Per-role configuration: distinct actors in the design get distinct system prompts / settings. */
export const ROLE_CONFIG: Record<ModelRole, { name: string; system: string; model?: string; effort?: string }> = {
  model_1: {
    name: "generator",
    system:
      "You are an illustrator that draws images as self-contained SVG code. You output only valid SVG markup in the requested JSON field.",
    model: process.env.MODEL_GENERATOR,
  },
  model_2: {
    name: "prompt analyst",
    system:
      "You analyse and rewrite text-to-image prompts. You are precise, literal, and never invent requirements that are not in the input.",
    model: process.env.MODEL_ANALYST,
  },
  model_3: {
    name: "visual question answerer",
    system:
      "You answer yes/no questions about images strictly from what is visible. You answer 'yes' only when the image clearly shows it.",
    model: process.env.MODEL_EVALUATOR,
    effort: "low",
  },
  model_4: {
    name: "region editor",
    system:
      "You edit SVG images. You change only what the instruction asks for, inside the marked regions, and keep everything else byte-for-byte where possible.",
    model: process.env.MODEL_EDITOR,
  },
  model_5: {
    name: "layout extractor",
    system:
      "You convert images into spatial layouts: the objects visible and their bounding boxes in normalized coordinates. Be deterministic and literal.",
    model: process.env.MODEL_LAYOUT,
    effort: "low",
  },
};

export interface ModelCall<T> {
  role: ModelRole;
  prompt: string;
  schema: ZodType<T>;
  /** Absolute paths to PNG/JPEG files the model must look at. */
  images?: string[];
  /** Working directory; image files must live inside it. */
  cwd: string;
}

export class ModelError extends Error {}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const cfg = ROLE_CONFIG[call.role];
  let prompt = call.prompt;
  if (call.images?.length) {
    prompt =
      `First use the Read tool to look at these image files (in this order):\n` +
      call.images.map((p, i) => `  [image ${i + 1}] ${p}`).join("\n") +
      `\n\n` +
      prompt;
  }
  const raw = await runClaudeCli({
    prompt,
    system: cfg.system,
    jsonSchema: zodToJsonSchema(call.schema),
    allowRead: !!call.images?.length,
    cwd: call.cwd,
    model: cfg.model,
    effort: cfg.effort,
  });
  const parsed = call.schema.safeParse(raw);
  if (!parsed.success) {
    throw new ModelError(`${cfg.name} returned invalid output: ${parsed.error.message.slice(0, 400)}`);
  }
  return parsed.data;
}

interface CliArgs {
  prompt: string;
  system: string;
  jsonSchema: object;
  allowRead: boolean;
  cwd: string;
  model?: string;
  effort?: string;
}

function runClaudeCli(a: CliArgs): Promise<unknown> {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--no-session-persistence",
    "--json-schema",
    JSON.stringify(a.jsonSchema),
    "--append-system-prompt",
    a.system,
    "--tools",
    a.allowRead ? "Read" : "",
  ];
  if (a.allowRead) args.push("--allowedTools", "Read");
  if (a.model) args.push("--model", a.model);
  if (a.effort) args.push("--effort", a.effort);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { cwd: a.cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), Number(process.env.MODEL_TIMEOUT_MS || 300_000));
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => reject(new ModelError(`could not start claude CLI: ${e.message}`)));
    child.on("close", (code) => {
      clearTimeout(timer);
      let envelope: any;
      try {
        envelope = JSON.parse(out);
      } catch {
        return reject(new ModelError(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (envelope.is_error) return reject(new ModelError(`model error: ${String(envelope.result).slice(0, 500)}`));
      if (envelope.structured_output !== undefined) return resolve(envelope.structured_output);
      // Fallback: parse JSON from the text result.
      const text: string = envelope.result ?? "";
      const m = text.match(/\{[\s\S]*\}/);
      if (!m) return reject(new ModelError("model returned no JSON"));
      try {
        resolve(JSON.parse(m[0]));
      } catch {
        reject(new ModelError("model returned malformed JSON"));
      }
    });
    child.stdin.end(a.prompt);
  });
}

/** Run fn with one retry on failure (generative outputs are validated; a bad sample is regenerated once). */
export async function withRetry<T>(fn: () => Promise<T>, tries = 2): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
    }
  }
  throw last;
}
