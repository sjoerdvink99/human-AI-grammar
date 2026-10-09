// The single model-provider function. Swap the body to use another provider.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

export interface ModelRequest {
  system: string;
  prompt: string;
  /** JSON Schema the output must follow. */
  schema: object;
}

const MODEL = process.env.CLAUDE_MODEL ?? "sonnet";
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

/** Calls the local Claude Code CLI (`claude -p --output-format json`) and returns parsed structured output. */
export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p", req.prompt,
    "--output-format", "json",
    "--model", MODEL,
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", req.system,
    "--json-schema", JSON.stringify(req.schema),
  ];
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Model call timed out")); }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  const envelope = JSON.parse(stdout);
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result ?? envelope.subtype}`);
  if (envelope.structured_output) return envelope.structured_output as T;
  // Fallback: parse JSON from the text result.
  const text: string = envelope.result ?? "";
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Model returned no JSON");
  return JSON.parse(match[0]) as T;
}
