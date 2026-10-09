// The single model-provider function. Swap the body to change provider (e.g. Anthropic API).
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MODEL = process.env.MODEL ?? "haiku";
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 90_000);
// Run the CLI in an empty directory so no project files or CLAUDE.md leak into the context.
const SANDBOX_DIR = mkdtempSync(join(tmpdir(), "systemx-model-"));

export interface ModelRequest {
  system: string;
  prompt: string;
}

/** Calls the model and returns its text reply. */
export async function callModel({ system, prompt }: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    prompt,
    "--output-format",
    "json",
    "--model",
    MODEL,
    "--system-prompt",
    system,
    "--tools",
    "",
    "--no-session-persistence",
  ];
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: SANDBOX_DIR, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("model call timed out"));
    }, TIMEOUT_MS);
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
        if (parsed.is_error || code !== 0) return reject(new Error(parsed.result ?? `claude exited ${code}: ${err}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`could not parse claude output (exit ${code}): ${err || out.slice(0, 300)}`));
      }
    });
  });
}

/** Extracts the first JSON value from a model reply (tolerates code fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model reply");
  const open = body[start];
  const close = open === "[" ? "]" : "}";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
