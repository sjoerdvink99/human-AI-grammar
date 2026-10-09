// The single model-provider boundary. Every [model …] step goes through callModel().
// Current provider: the locally installed Claude Code CLI in print mode with structured output.
// To swap providers, replace the body of callModel() and keep its signature.
import { spawn } from "node:child_process";

export interface ModelCall {
  system: string;
  prompt: string;
  /** JSON Schema the output must follow. */
  schema: object;
}

export async function callModel({ system, prompt, schema }: ModelCall): Promise<unknown> {
  const args = [
    "-p",
    "--output-format",
    "json",
    "--json-schema",
    // The CLI's validator rejects the draft-2020-12 $schema URI that zod emits.
    JSON.stringify(schema, (k, v) => (k === "$schema" ? undefined : v)),
    "--system-prompt",
    system,
    "--tools",
    "",
  ];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Model call timed out"));
    }, Number(process.env.MODEL_TIMEOUT_MS ?? 240_000));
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
    child.stdin.end(prompt);
  });

  const envelope = JSON.parse(stdout) as { is_error?: boolean; result?: string; structured_output?: unknown };
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result ?? "unknown"}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output;
  // Fallback: parse the first JSON object in the text result.
  const text = envelope.result ?? "";
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("Model returned no JSON");
  return JSON.parse(match[0]);
}
