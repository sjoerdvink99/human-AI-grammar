// The single model-provider function. Swap the body of callModel to change provider.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

export interface ModelRequest {
  model: string; // e.g. "haiku" | "sonnet" | "opus"
  system: string;
  prompt: string;
  schema: object; // JSON Schema for structured output
  timeoutMs?: number;
}

/** Calls the model and returns its structured (JSON) output. Throws on failure. */
export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    req.prompt,
    "--output-format",
    "json",
    "--model",
    req.model,
    "--tools",
    "",
    "--no-session-persistence",
    "--system-prompt",
    req.system,
    "--json-schema",
    JSON.stringify(req.schema),
  ];
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("model call timed out"));
    }, req.timeoutMs ?? 120_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  const envelope = JSON.parse(stdout);
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 500)}`);
  if (envelope.structured_output) return envelope.structured_output as T;
  // Fallback: parse JSON from the text result.
  const text: string = envelope.result ?? "";
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("model returned no JSON");
  return JSON.parse(match[0]) as T;
}
