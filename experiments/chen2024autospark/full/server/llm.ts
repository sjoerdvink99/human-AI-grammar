// The single model-provider function. Every model step in the design calls callModel().
// To swap provider (e.g. the Anthropic API, OpenAI, a local model), replace this file only.
import { spawn } from "node:child_process";
import os from "node:os";

export type ModelRole = "model_1" | "model_2" | "model_3" | "model_4" | "model_5" | "model_6";

/** Each design actor is a distinct configuration (model + system prompt are chosen per role). */
const ROLE_MODEL: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? "haiku", // language model: extraction / consolidation
  model_2: process.env.MODEL_2 ?? "haiku", // text embedding model (axis ratings)
  model_3: process.env.MODEL_3 ?? "sonnet", // large language model: expand / compose
  model_4: process.env.MODEL_4 ?? "sonnet", // vision-language model: feature extraction
  model_5: process.env.MODEL_5 ?? "sonnet", // text-to-image model (SVG renderer)
  model_6: process.env.MODEL_6 ?? "haiku", // vision-language embedding model (axis ratings)
};

export interface ModelRequest {
  role: ModelRole;
  system: string;
  prompt: string;
  /** absolute paths of image files the model must look at (PNG/JPEG) */
  imagePaths?: string[];
  timeoutMs?: number;
}

let active = 0;
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

/** Returns the model's raw text reply. */
export function callModel(req: ModelRequest): Promise<string> {
  return slot(() => runClaude(req));
}

function runClaude(req: ModelRequest): Promise<string> {
  const images = req.imagePaths ?? [];
  let prompt = req.prompt;
  if (images.length) {
    prompt =
      `Use the Read tool to view these image files before answering:\n` +
      images.map((p, i) => `IMAGE ${i + 1}: ${p}`).join("\n") +
      `\n\n` +
      prompt;
  }
  const args = [
    "-p",
    prompt,
    "--output-format",
    "json",
    "--model",
    ROLE_MODEL[req.role],
    "--system-prompt",
    req.system,
  ];
  if (images.length) args.push("--tools", "Read", "--allowedTools", "Read");
  else args.push("--tools", "");

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: os.tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${req.role} timed out`));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${req.role}: ${parsed.result ?? "model error"}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`${req.role}: claude exited ${code}: ${err || out.slice(0, 500)}`));
      }
    });
  });
}

/** Extract the first JSON value from a model reply (tolerates code fences / prose). */
export function parseJsonReply<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model reply");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Call a model, parse JSON, validate; retry once on failure. */
export async function callModelJson<T>(req: ModelRequest, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel(
        attempt === 0 ? req : { ...req, prompt: req.prompt + "\n\nIMPORTANT: reply with valid JSON only, exactly matching the schema." },
      );
      return validate(parseJsonReply(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
