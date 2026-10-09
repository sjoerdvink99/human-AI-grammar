// The single model-provider boundary. Swap the body of callModel() to change providers.
import { spawn } from "node:child_process";

export interface ModelCall {
  system: string;
  prompt: string;
  /** JSON Schema the response must satisfy (structured output). */
  schema: object;
  timeoutMs?: number;
}

export class ModelError extends Error {}

/**
 * Calls the locally installed Claude Code CLI in print mode:
 *   claude -p --output-format json --json-schema <schema> --tools "" ...
 * started with CLAUDECODE removed from the environment. Returns the parsed structured output.
 */
export async function callModel({ system, prompt, schema, timeoutMs = 240_000 }: ModelCall): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(schema),
    "--system-prompt",
    system,
    "--tools",
    "",
    "--no-session-persistence",
  ];
  if (process.env.MODEL_NAME) args.push("--model", process.env.MODEL_NAME);

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new ModelError(`model call timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ModelError(`could not start claude CLI: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude CLI exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    // prompt via stdin avoids argument-length limits for long code
    child.stdin.end(prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ModelError(`unparseable CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new ModelError(`model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output;
  // fallback: parse JSON out of the text result
  const text = envelope.result ?? "";
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new ModelError("model returned no JSON");
  return JSON.parse(match[0]);
}
