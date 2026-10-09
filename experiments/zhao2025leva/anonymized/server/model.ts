// The single model provider boundary. Every [model …] step in the design goes through callModel().
// The current provider is the locally installed Claude Code CLI, run as `claude -p --output-format json`
// with CLAUDECODE removed from the environment. To swap providers, replace `runProvider`.
import { spawn } from "node:child_process";
import os from "node:os";
import type { ZodType } from "zod";

const SYSTEM =
  "You are a component inside a data-analysis application. You never use tools. " +
  "You answer with exactly one JSON value that matches the requested shape. No markdown fences and no prose outside the JSON.";

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

async function runProvider(prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json", "--tools", "", "--no-session-persistence", "--system-prompt", SYSTEM];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Model call timed out")); }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`Model error: ${envelope.result ?? envelope.subtype}`));
        resolve(String(envelope.result ?? ""));
      } catch {
        reject(new Error(`claude exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pulls the first JSON object or array out of a model reply. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/^```(?:json)?\s*/m, "").replace(/```\s*$/m, "").trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const start = cleaned.search(/[[{]/);
  if (start < 0) throw new Error("No JSON in model output");
  const open = cleaned[start], close = open === "{" ? "}" : "]";
  const end = cleaned.lastIndexOf(close);
  return JSON.parse(cleaned.slice(start, end + 1));
}

/**
 * Runs one model operation. `schema` validates the output, and `check` applies the
 * design-level constraints (for example, that fields exist in r1). On an invalid output it retries
 * once with the error appended to the prompt.
 */
export async function callModel<T>(
  operation: string,
  prompt: string,
  schema: ZodType<T>,
  check: (value: T) => T = (v) => v,
): Promise<T> {
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const full = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid: ${lastError}\nReturn corrected JSON only.`;
    const t0 = Date.now();
    const raw = await runProvider(full);
    try {
      const parsed = schema.parse(extractJson(raw));
      const value = check(parsed);
      console.log(`[model ${operation}] ok in ${Date.now() - t0} ms`);
      return value;
    } catch (e) {
      lastError = e instanceof Error ? e.message.slice(0, 600) : String(e);
      console.warn(`[model ${operation}] invalid output (attempt ${attempt + 1}): ${lastError}`);
    }
  }
  throw new Error(`Model output for "${operation}" failed validation: ${lastError}`);
}
