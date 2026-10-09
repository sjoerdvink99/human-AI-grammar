// The single swap point for the model provider.
// Every [model …] step in the design goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelCallOptions {
  /** System-style framing prepended to the prompt. */
  system?: string;
  timeoutMs?: number;
}

export async function callModel(prompt: string, opts: ModelCallOptions = {}): Promise<string> {
  const fullPrompt = opts.system ? `${opts.system}\n\n${prompt}` : prompt;
  const env = { ...process.env };
  delete env.CLAUDECODE; // must not look like a nested Claude Code session
  const args = ["-p", "--output-format", "json"];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, {
      env,
      cwd: os.tmpdir(), // keep project files / CLAUDE.md out of the model context
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Model call timed out"));
    }, opts.timeoutMs ?? 240_000);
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
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? parsed.subtype}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`Claude CLI exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.write(fullPrompt);
    child.stdin.end();
  });
}

/** Extract the first JSON object from a model reply (tolerates code fences / prose). */
export function parseJsonReply<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Model reply contained no JSON object");
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Call the model and validate its JSON reply; retries once with the validation error. */
export async function callModelJson<T>(
  prompt: string,
  validate: (value: unknown) => T,
  opts: ModelCallOptions = {},
): Promise<T> {
  let lastError: unknown;
  let p = prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await callModel(p, opts);
      return validate(parseJsonReply(reply));
    } catch (e) {
      lastError = e;
      p = `${prompt}\n\nYour previous reply was invalid: ${(e as Error).message}. Reply again with valid JSON only.`;
    }
  }
  throw lastError;
}
