import { spawn } from "node:child_process";
import path from "node:path";
import type { z } from "zod";

export interface ModelRequest {
  /** Which model role in the design this call implements (model_1 … model_4). Used for logging/config. */
  role: "model_1" | "model_2" | "model_3" | "model_4";
  prompt: string;
  /** Absolute paths of images the model must look at. */
  imagePaths?: string[];
  model?: string;
  timeoutMs?: number;
}

const DEFAULT_MODEL = process.env.CLAUDE_MODEL || "sonnet";
const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";

/**
 * The single provider function. Every model step goes through here.
 * Current provider: the local Claude Code CLI (`claude -p --output-format json`), started with
 * CLAUDECODE removed from the environment. Replace the body to swap providers.
 */
export async function callModel(req: ModelRequest): Promise<string> {
  const images = req.imagePaths ?? [];
  let prompt = req.prompt;
  if (images.length > 0) {
    prompt =
      `First use the Read tool to view these image file(s): ${images.join(", ")}\n` +
      `Do not use any other tools.\n\n` +
      prompt;
  }
  const args = ["-p", "--output-format", "json", "--model", req.model || DEFAULT_MODEL];
  if (images.length > 0) {
    args.push("--allowedTools", "Read");
    for (const dir of new Set(images.map((p) => path.dirname(p)))) args.push("--add-dir", dir);
  } else {
    args.push("--disallowedTools", "Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Task");
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, {
      env,
      cwd: images.length > 0 ? path.dirname(images[0]) : process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${req.role}: model call timed out`));
    }, req.timeoutMs ?? 300_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${req.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let parsed: { result?: string; is_error?: boolean; subtype?: string };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`${req.role}: could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error || typeof parsed.result !== "string") {
    throw new Error(`${req.role}: model error (${parsed.subtype ?? "unknown"}): ${String(parsed.result ?? "").slice(0, 300)}`);
  }
  console.log(`[${req.role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return parsed.result;
}

/** Extract the first JSON object from model text. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model and validate its JSON output against a schema; retry once with the validation error. */
export async function callModelJson<T>(req: ModelRequest, schema: z.ZodType<T>): Promise<T> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      attempt === 0
        ? req.prompt
        : `${req.prompt}\n\nYour previous answer was invalid: ${lastErr}\nReturn ONLY valid JSON matching the format.`;
    const text = await callModel({ ...req, prompt });
    try {
      const result = schema.safeParse(extractJson(text));
      if (result.success) return result.data;
      lastErr = result.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  throw new Error(`${req.role}: invalid output after retry: ${lastErr}`);
}
