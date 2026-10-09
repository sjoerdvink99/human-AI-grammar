// The single model-provider boundary. Every model step calls `callModel`.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of `callModel` only.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { z } from "zod";

export interface ModelCall<T> {
  /** Role name, used for logging (e.g. "model_1 extract"). */
  role: string;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  /** Absolute paths of image files the model may read. */
  imagePaths?: string[];
  timeoutMs?: number;
}

const WORKDIR = mkdtempSync(path.join(tmpdir(), "systemx-llm-"));

function runClaude(fullPrompt: string, system: string, imagePaths: string[], timeoutMs: number): Promise<string> {
  const args = ["-p", fullPrompt, "--output-format", "json", "--append-system-prompt", system];
  if (imagePaths.length) {
    args.push("--allowedTools", "Read");
    for (const p of new Set(imagePaths.map((p) => path.dirname(p)))) args.push("--add-dir", p);
  } else {
    args.push("--disallowedTools", "Bash,Edit,Write,Read,WebFetch,WebSearch,Glob,Grep,Task");
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: WORKDIR, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`claude CLI timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude CLI error: ${envelope.result}`));
        resolve(String(envelope.result ?? ""));
      } catch {
        reject(new Error(`Could not parse claude CLI output: ${out.slice(0, 400)}`));
      }
    });
  });
}

/** Pull the first JSON object/array out of a model's text reply. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error("No JSON in model output");
  const open = candidate[start];
  const close = open === "{" ? "}" : "]";
  const end = candidate.lastIndexOf(close);
  return JSON.parse(candidate.slice(start, end + 1));
}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const { role, system, schema, imagePaths = [], timeoutMs = 180_000 } = call;
  let prompt = call.prompt + "\n\nRespond with a single JSON value only, no prose, no code fences.";
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const t0 = Date.now();
    try {
      const text = await runClaude(prompt, system, imagePaths, timeoutMs);
      const parsed = schema.safeParse(extractJson(text));
      console.log(`[${role}] attempt ${attempt} in ${Date.now() - t0} ms -> ${parsed.success ? "valid" : "invalid"}`);
      if (parsed.success) return parsed.data;
      lastError = parsed.error;
      prompt = call.prompt + `\n\nYour previous answer failed validation: ${parsed.error.message.slice(0, 600)}\nRespond with corrected JSON only.`;
    } catch (e) {
      console.warn(`[${role}] attempt ${attempt} failed:`, (e as Error).message);
      lastError = e;
    }
  }
  throw new Error(`${role} failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}
