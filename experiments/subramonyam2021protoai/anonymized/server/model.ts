// The single provider boundary for every [model ...] step.
// Swap the body of callModel() to change provider (e.g. the Anthropic SDK).
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelCallOptions {
  /** Optional model alias passed to the CLI (e.g. "sonnet"). */
  model?: string;
  timeoutMs?: number;
}

export async function callModel(prompt: string, opts: ModelCallOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE; // the CLI refuses nested runs when this is set
  const args = ["-p", "--output-format", "json"];
  const model = opts.model ?? process.env.SYSTEMX_MODEL;
  if (model) args.push("--model", model);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, {
      env,
      cwd: os.tmpdir(), // keep project files/CLAUDE.md out of the model's context
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Model call timed out"));
    }, opts.timeoutMs ?? 180_000);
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
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? "model error")));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude exited with ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object/array from a model reply (tolerates code fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("No JSON in model output");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
