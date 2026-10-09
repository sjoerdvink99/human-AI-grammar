// The single swappable model provider. Every model step in the design goes through callModel().
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelCall {
  /** which design role is calling: model_1, model_2, or the system under test (tool_1) */
  role: "model_1" | "model_2" | "sut";
  system: string;
  prompt: string;
  /** model alias; defaults per role */
  model?: string;
  timeoutMs?: number;
}

const DEFAULT_MODEL: Record<ModelCall["role"], string> = {
  model_1: process.env.MODEL_1 ?? "sonnet",
  model_2: process.env.MODEL_2 ?? "haiku",
  sut: process.env.SUT_MODEL ?? "haiku",
};

/** Call the locally installed Claude Code CLI in print mode. Returns the text result. */
export async function callModel(call: ModelCall): Promise<string> {
  const model = call.model ?? DEFAULT_MODEL[call.role];
  const args = ["-p", "--output-format", "json", "--model", model, "--system-prompt", call.system, "--tools", ""];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`model call timed out after ${call.timeoutMs ?? 180000}ms`));
    }, call.timeoutMs ?? 180000);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? stdout.slice(0, 300)}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${stderr.slice(0, 500) || stdout.slice(0, 500)}`));
      }
    });
    child.stdin.write(call.prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON value from a model reply (tolerates code fences / prose). */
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

/**
 * Call a model expecting JSON; validate with `validate` (throws on invalid) and retry once
 * with the validation error fed back.
 */
export async function callModelJson<T>(call: ModelCall, validate: (v: unknown) => T, retries = 2): Promise<T> {
  let prompt = call.prompt;
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const text = await callModel({ ...call, prompt });
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      prompt = `${call.prompt}\n\nYour previous reply was invalid (${(e as Error).message}). Reply again with ONLY valid JSON matching the schema.`;
    }
  }
  throw lastErr;
}

/** Run async tasks with bounded concurrency. */
export async function pool<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  });
  await Promise.all(workers);
  return out;
}

export function chunk<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
}
