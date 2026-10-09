import { spawn } from "node:child_process";

/**
 * The single provider boundary. Every model step ([model generate], [model modify], [model expand],
 * [model translate]) goes through this function. Swap the body to use another provider.
 *
 * Current provider: the locally installed Claude Code CLI, `claude -p --output-format json`,
 * started with CLAUDECODE removed from the environment and with all built-in tools disabled.
 */
export async function callModel(prompt: string, opts: { system?: string; timeoutMs?: number } = {}): Promise<string> {
  const args = ["-p", "--output-format", "json", "--tools", "", "--no-session-persistence"];
  if (opts.system) args.push("--system-prompt", opts.system);
  if (process.env.MODEL) args.push("--model", process.env.MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Model call timed out"));
    }, opts.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? "unknown"}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude exited with ${code}: ${err || out.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Parse the first JSON object in a model reply (tolerates code fences and surrounding prose). */
export function parseJsonReply<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Model reply did not contain a JSON object");
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Call the model expecting JSON, validate it, retry once with the validation error on failure. */
export async function callModelJson<T>(
  prompt: string,
  validate: (v: unknown) => T,
  system?: string,
): Promise<T> {
  let lastErr: unknown;
  let p = prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await callModel(p, { system });
    try {
      return validate(parseJsonReply(reply));
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous reply was invalid (${(e as Error).message}). Reply with only the JSON object.`;
    }
  }
  throw lastErr;
}
