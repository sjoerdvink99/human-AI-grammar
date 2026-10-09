import { spawn } from "node:child_process";
import path from "node:path";
import fs from "node:fs";

/**
 * The single model-provider function. Every model step ([model train], [model generate]~)
 * goes through callModel(); swap this implementation to change provider.
 *
 * Current provider: the local Claude Code CLI, `claude -p --output-format json`,
 * started with CLAUDECODE removed from the environment.
 */
export interface ModelCall {
  /** short name of the operation, for logs */
  op: string;
  prompt: string;
  /** absolute paths of images the model may look at (via the CLI's Read tool) */
  imagePaths?: string[];
  timeoutMs?: number;
}

export async function callModel(call: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json"];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  let prompt = call.prompt;
  if (call.imagePaths?.length) {
    args.push("--allowedTools", "Read");
    prompt += `\n\nLook at these image files with the Read tool before answering:\n${call.imagePaths.map((p) => `- ${p}`).join("\n")}`;
  } else {
    args.push("--allowedTools", "");
  }
  const cwd = path.resolve("data/tmp");
  fs.mkdirSync(cwd, { recursive: true });
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`model call ${call.op} timed out`)); }, call.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      console.log(`[model ${call.op}] exit ${code} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`model error: ${env.result ?? "unknown"}`));
        resolve(String(env.result ?? ""));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from a model reply (tolerates ```json fences and prose). */
export function parseJsonReply<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{"), end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("model reply contained no JSON object");
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Call the model, parse + validate JSON, retry once with the validation error appended. */
export async function callModelJson<T>(call: ModelCall, validate: (raw: unknown) => T, attempts = 2): Promise<T> {
  let lastErr: unknown;
  let prompt = call.prompt;
  for (let i = 0; i < attempts; i++) {
    try {
      const text = await callModel({ ...call, prompt });
      return validate(parseJsonReply(text));
    } catch (e) {
      lastErr = e;
      console.warn(`[model ${call.op}] attempt ${i + 1} failed: ${(e as Error).message}`);
      prompt = `${call.prompt}\n\nYour previous answer was rejected: ${(e as Error).message}. Reply again with only the JSON object in the exact format.`;
    }
  }
  throw lastErr;
}
