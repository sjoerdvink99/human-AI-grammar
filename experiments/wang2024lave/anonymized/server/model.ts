// The single provider boundary for every generative model step (model_1, model_2, model_3).
// Swap the body of callModel() to use another provider.
import { spawn } from "node:child_process";

export interface ModelOptions {
  /** Directories whose files the model may read (used by model_1 to look at keyframes). */
  readableDirs?: string[];
  model?: string;
  timeoutMs?: number;
}

export async function callModel(prompt: string, opts: ModelOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json", "--model", opts.model ?? process.env.MODEL ?? "sonnet"];
  if (opts.readableDirs?.length) {
    args.push("--tools", "Read", "--allowedTools", "Read");
    for (const d of opts.readableDirs) args.push("--add-dir", d);
  } else {
    args.push("--tools", "");
  }
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: opts.readableDirs?.[0] ?? process.cwd() });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("model call timed out"));
    }, opts.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? "model error")));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out}`.slice(0, 800)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Call the model and parse a JSON object from its answer, validating with `check`. Retries once. */
export async function callModelJSON<T>(
  prompt: string,
  check: (v: unknown) => T,
  opts: ModelOptions = {},
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${String(lastErr)}). Reply with valid JSON only.`;
    const text = await callModel(p, opts);
    try {
      return check(extractJSON(text));
    } catch (e) {
      lastErr = e instanceof Error ? e.message : e;
    }
  }
  throw new Error(`model returned invalid output: ${String(lastErr)}`);
}

export function extractJSON(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON found");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
