// The single model-provider boundary. Every [model_n op] in the design goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`), started
// with CLAUDECODE removed from the environment. Swap the body of runClaudeCli() to change provider.
import { spawn } from "node:child_process";
import { z } from "zod";

/** Distinct model roles from the design, each with its own configuration. */
export type ModelRole = "model_1" | "model_3" | "model_4";

const ROLE_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  // model_1: frame captioner (vision)
  model_1: {
    model: process.env.MODEL_1 ?? "haiku",
    system:
      "You caption keyframes from an instructional video. Be concrete: objects, hands, actions, on-screen text. No speculation about sound.",
  },
  // model_3: watches the user's workspace and judges progress (vision)
  model_3: {
    model: process.env.MODEL_3 ?? "sonnet",
    system:
      "You look at a snapshot of a person's workspace while they follow an instructional video, and judge their progress. The person may be blind or have low vision, so describe things non-visually where possible (positions relative to the person, counts, states).",
  },
  // model_4: the spoken conversational assistant
  model_4: {
    model: process.env.MODEL_4 ?? "sonnet",
    system:
      "You are a voice assistant helping a person follow an instructional video while they do the task. Everything you write will be read aloud: plain sentences, no markdown, no lists with symbols, no emojis. Be brief and concrete.",
  },
};

export interface ModelCall<T> {
  role: ModelRole;
  /** Name of the design operation, used for logging, e.g. "model_4 assign". */
  op: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** Absolute image paths the model may read (enables the Read tool only). */
  images?: string[];
}

export class ModelError extends Error {}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const cfg = ROLE_CONFIG[call.role];
  const jsonSchema = z.toJSONSchema(call.schema) as Record<string, unknown>;
  delete jsonSchema.$schema;
  let prompt = call.prompt;
  if (call.images?.length) {
    prompt =
      `Use the Read tool to view these image files before answering:\n` +
      call.images.map((p, i) => `Image ${i + 1}: ${p}`).join("\n") +
      `\n\n` +
      prompt;
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    try {
      const raw = await runClaudeCli({ prompt, system: cfg.system, model: cfg.model, schema: jsonSchema, images: call.images ?? [] });
      const parsed = call.schema.safeParse(raw);
      if (!parsed.success) throw new ModelError(`${call.op}: output failed validation: ${parsed.error.message}`);
      console.log(`[${call.op}] ${cfg.model} ok in ${Date.now() - started}ms`);
      return parsed.data;
    } catch (e) {
      lastErr = e;
      console.warn(`[${call.op}] attempt ${attempt + 1} failed:`, (e as Error).message);
    }
  }
  throw lastErr instanceof Error ? lastErr : new ModelError(String(lastErr));
}

interface CliArgs {
  prompt: string;
  system: string;
  model: string;
  schema: Record<string, unknown>;
  images: string[];
}

function runClaudeCli(a: CliArgs): Promise<unknown> {
  const args = [
    "-p",
    a.prompt,
    "--output-format",
    "json",
    "--model",
    a.model,
    "--append-system-prompt",
    a.system,
    "--json-schema",
    JSON.stringify(a.schema),
  ];
  if (a.images.length) {
    const dirs = [...new Set(a.images.map((p) => p.slice(0, p.lastIndexOf("/"))))];
    args.push("--tools", "Read", "--allowedTools", "Read", "--add-dir", ...dirs);
  } else {
    args.push("--tools", "");
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    const timer = setTimeout(() => child.kill("SIGKILL"), Number(process.env.MODEL_TIMEOUT_MS ?? 180_000));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const res = JSON.parse(out);
        if (res.is_error) return reject(new ModelError(`claude error: ${res.result ?? res.subtype}`));
        if (res.structured_output !== undefined) return resolve(res.structured_output);
        // fallback: parse JSON from the text result
        const m = String(res.result ?? "").match(/\{[\s\S]*\}|\[[\s\S]*\]/);
        if (m) return resolve(JSON.parse(m[0]));
        reject(new ModelError("claude returned no structured output"));
      } catch {
        reject(new ModelError(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
  });
}
