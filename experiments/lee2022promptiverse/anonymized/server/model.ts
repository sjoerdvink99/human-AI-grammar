// The single provider boundary: every model step goes through callModel().
// Default provider: the local Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelRequest {
  system: string;
  prompt: string;
  schema: object; // JSON Schema for structured output
}

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

export async function callModel<T>(req: ModelRequest): Promise<T> {
  return claudeCli<T>(req);
}

function claudeCli<T>({ system, prompt, schema }: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--tools", "",
    "--system-prompt", system,
    "--json-schema", JSON.stringify(schema),
  ];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: os.tmpdir() });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Model call timed out"));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => (clearTimeout(timer), reject(e)));
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) throw new Error(envelope.result || "Model returned an error");
        if (envelope.structured_output) return resolve(envelope.structured_output as T);
        resolve(parseJsonLoose(String(envelope.result)) as T);
      } catch (e) {
        reject(new Error(`claude CLI failed (exit ${code}): ${(e as Error).message} ${err.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

function parseJsonLoose(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[{[]/);
  return JSON.parse(body.slice(start));
}
