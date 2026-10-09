// The single model-provider function. Every [model op] in the design goes
// through callModel(); swap the provider here without touching callers.
import { spawn } from "node:child_process";
import path from "node:path";
import type { z } from "zod";

export interface ModelRequest<T> {
  /** design actor, e.g. "model_1" — selects per-role model config */
  role: "model_1" | "model_2" | "model_3";
  system: string;
  prompt: string;
  /** absolute paths of images the model must look at */
  images?: string[];
  /** JSON schema handed to the provider for structured output */
  jsonSchema: object;
  /** zod schema used to validate whatever comes back */
  validate: z.ZodType<T>;
  timeoutMs?: number;
}

export class ModelError extends Error {}

const PROVIDER = process.env.MODEL_PROVIDER ?? "claude-cli";

function modelFor(role: string): string {
  const key = `MODEL_${role.split("_")[1]}`;
  return process.env[key] ?? process.env.MODEL ?? "haiku";
}

export async function callModel<T>(req: ModelRequest<T>): Promise<T> {
  let raw: unknown;
  if (PROVIDER === "mock") raw = await mockProvider(req);
  else raw = await claudeCliProvider(req);
  const parsed = req.validate.safeParse(raw);
  if (!parsed.success) {
    throw new ModelError(`${req.role} returned invalid output: ${parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join("; ")}`);
  }
  return parsed.data;
}

function claudeCliProvider<T>(req: ModelRequest<T>): Promise<unknown> {
  const images = req.images ?? [];
  const imageText = images.length
    ? `\n\nImages (open each with the Read tool before answering, in this order):\n${images.map((p, i) => `${i + 1}. ${p}`).join("\n")}`
    : "";
  const args = [
    "-p",
    req.prompt + imageText,
    "--output-format", "json",
    "--model", modelFor(req.role),
    "--system-prompt", req.system,
    "--json-schema", JSON.stringify(req.jsonSchema),
    "--tools", images.length ? "Read" : "",
    "--no-session-persistence",
  ];
  if (images.length) {
    args.push("--allowedTools", "Read");
    for (const d of new Set(images.map((p) => path.dirname(p)))) args.push("--add-dir", d);
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new ModelError(`${req.role} timed out`));
    }, req.timeoutMs ?? 90_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ModelError(`could not start claude CLI: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new ModelError(`${req.role}: ${envelope.result ?? envelope.subtype}`));
        if (envelope.structured_output) return resolve(envelope.structured_output);
        resolve(extractJson(String(envelope.result ?? "")));
      } catch {
        reject(new ModelError(`${req.role}: claude exited ${code}: ${(err || out).slice(0, 300)}`));
      }
    });
  });
}

/** Fallback when structured_output is missing: take the first JSON object in the text. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new ModelError("no JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}

/** Deterministic stand-in used only by tests (MODEL_PROVIDER=mock). */
async function mockProvider<T>(req: ModelRequest<T>): Promise<unknown> {
  if (req.role === "model_1")
    return { objects: [{ label: "mug", confidence: 0.9, bbox: [0.4, 0.5, 0.1, 0.15] }] };
  if (req.role === "model_2") return { actions: [{ verb: "pick up", noun: "mug", confidence: 0.7 }] };
  return { currentStep: 1, stepText: "step", completedSteps: [], status: "in_progress", error: null, confidence: 0.6 };
}
