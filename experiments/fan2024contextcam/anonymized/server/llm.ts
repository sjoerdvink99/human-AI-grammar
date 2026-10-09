// The single provider function. Every model step in the design goes through callModel().
// Swap the body of this function to change provider (e.g. the Anthropic API).
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname } from "node:path";

export interface ModelCall {
  /** Role-specific system prompt (model_1 … model_8). */
  system: string;
  /** Operation-specific task prompt, built only from the preceding state. */
  prompt: string;
  /** Absolute paths of files the model may read (e.g. an uploaded image). */
  readFiles?: string[];
  timeoutMs?: number;
}

export async function callModel(call: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json", "--append-system-prompt", call.system];
  if (process.env.MODEL) args.push("--model", process.env.MODEL);
  if (call.readFiles?.length) {
    args.push("--tools", "Read", "--allowedTools", "Read");
  } else {
    args.push("--tools", "");
  }
  const cwd = call.readFiles?.length ? dirname(call.readFiles[0]) : tmpdir();
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { env, cwd, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("model call timed out"));
    }, call.timeoutMs ?? 240_000);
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
        if (parsed.is_error) return reject(new Error(String(parsed.result || "model error")));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      }
    });
    child.stdin.end(call.prompt);
  });
}

/** Extract the first JSON object/array from model text (handles ```json fences). */
export function parseJsonLoose(text: string): unknown {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model, parse JSON, validate; retry once on validation failure. */
export async function callModelJson<T>(call: ModelCall, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel(
      attempt === 0
        ? call
        : { ...call, prompt: `${call.prompt}\n\nYour previous answer was invalid (${String(lastErr)}). Return ONLY valid JSON in the required shape.` },
    );
    try {
      return validate(parseJsonLoose(text));
    } catch (e) {
      lastErr = e instanceof Error ? e.message : e;
    }
  }
  throw new Error(`invalid model output: ${String(lastErr)}`);
}
