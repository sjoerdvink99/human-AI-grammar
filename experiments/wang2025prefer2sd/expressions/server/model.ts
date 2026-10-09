// The single swap point for the model provider.
// Every model step (model_1 … model_5) calls callModel(); nothing else talks to a model.
import { spawn } from "node:child_process";

export interface ModelCall {
  role: string; // e.g. "model_3 evaluate" — logged for traceability
  system: string;
  prompt: string;
  timeoutMs?: number;
}

export interface ModelLogEntry {
  role: string;
  ms: number;
  ok: boolean;
  error?: string;
  at: string;
}
export const modelLog: ModelLogEntry[] = [];

/** Calls the local Claude Code CLI and returns the parsed JSON value the model produced. */
export async function callModel<T = unknown>({ role, system, prompt, timeoutMs = 240_000 }: ModelCall): Promise<T> {
  const t0 = Date.now();
  try {
    const text = await runClaude(system, prompt, timeoutMs);
    const value = extractJson(text) as T;
    modelLog.push({ role, ms: Date.now() - t0, ok: true, at: new Date().toISOString() });
    return value;
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    modelLog.push({ role, ms: Date.now() - t0, ok: false, error, at: new Date().toISOString() });
    throw new Error(`${role}: ${error}`);
  }
}

function runClaude(system: string, prompt: string, timeoutMs: number): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", "--output-format", "json", "--tools", "", "--append-system-prompt", system];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: process.env.CLAUDE_CWD ?? process.cwd() });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(String(envelope.result).slice(0, 500)));
        resolve(String(envelope.result ?? ""));
      } catch {
        reject(new Error(`unreadable CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error(`no JSON in model output: ${text.slice(0, 200)}`);
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
