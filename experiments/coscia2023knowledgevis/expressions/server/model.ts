// The single swap point for the model provider.
// Currently: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

export type ModelChoice = "haiku" | "sonnet" | "opus";
export const MODEL_CHOICES: ModelChoice[] = ["haiku", "sonnet", "opus"];

export interface ModelRequest {
  model: ModelChoice;
  system: string;
  prompt: string;
  timeoutMs?: number;
}

export async function callModel(req: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    req.prompt,
    "--output-format",
    "json",
    "--model",
    req.model,
    "--system-prompt",
    req.system,
    "--tools",
    "",
  ];
  return new Promise((resolve, reject) => {
    // Run from a neutral directory so the CLI does not pick up this project's context.
    const child = spawn("claude", args, { env, cwd: tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Model call timed out"));
    }, req.timeoutMs ?? 180_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 2000)));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 500)}`));
      }
    });
  });
}

/** Extract the first JSON object/array from a model reply (tolerates code fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("No JSON in model reply");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
