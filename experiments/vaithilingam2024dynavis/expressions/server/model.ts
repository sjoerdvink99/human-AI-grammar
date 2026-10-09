// The single provider boundary: every model step in the design goes through callModel().
// Swap the body of this function to use another provider (e.g. the Anthropic API).
import { spawn } from "node:child_process";

export interface ModelRequest {
  /** which design step this call implements, for logs */
  step: string;
  system: string;
  prompt: string;
  /** JSON Schema of the expected structured output */
  schema: Record<string, unknown>;
  timeoutMs?: number;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional, e.g. "sonnet"

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", req.system,
    "--json-schema", JSON.stringify(req.schema),
  ];
  if (CLAUDE_MODEL) args.push("--model", CLAUDE_MODEL);

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Model call "${req.step}" timed out.`));
    }, req.timeoutMs ?? 180_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start the Claude CLI (${CLAUDE_BIN}): ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`Claude CLI exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });

  let envelope: any;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Claude CLI returned non-JSON output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result ?? envelope.subtype).slice(0, 500)}`);
  console.log(`[model] ${req.step} ${Date.now() - started}ms`);
  if (envelope.structured_output && typeof envelope.structured_output === "object") return envelope.structured_output as T;
  return parseJsonText<T>(String(envelope.result ?? ""));
}

/** Fallback when structured output is missing: pull the first JSON object out of the text. */
export function parseJsonText<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("Model output contained no JSON object.");
  return JSON.parse(candidate.slice(start, end + 1)) as T;
}
