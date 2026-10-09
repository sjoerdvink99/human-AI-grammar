/**
 * The single model-provider boundary. Every model step in the design goes through `callModel`.
 * Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
 * spawned with CLAUDECODE removed from the environment. Swap by calling `setProvider`.
 */
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

export interface ModelRequest {
  /** Per-operation system prompt (one per model role / operation). */
  system: string;
  /** User content, built only from the representations in the preceding state. */
  prompt: string;
  /** JSON Schema for the structured output. */
  schema: object;
}

export type Provider = (req: ModelRequest) => Promise<unknown>;

export class ModelError extends Error {}

const claudeCliProvider: Provider = (req) =>
  new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      "-p",
      req.prompt,
      "--output-format", "json",
      "--system-prompt", req.system,
      "--json-schema", JSON.stringify(req.schema),
      "--tools", "",
      "--no-session-persistence",
      "--model", process.env.CLAUDE_MODEL ?? "sonnet",
    ];
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, {
      env,
      cwd: tmpdir(), // keep project files/CLAUDE.md out of the model's context
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), Number(process.env.MODEL_TIMEOUT_MS ?? 180_000));
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new ModelError(`Could not start claude CLI: ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      let parsed: any;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new ModelError(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new ModelError(`Model error: ${String(parsed.result).slice(0, 500)}`));
      if (parsed.structured_output !== undefined) return resolve(parsed.structured_output);
      // Fallback: parse JSON from the text result.
      const raw = String(parsed.result ?? "");
      const match = raw.match(/\{[\s\S]*\}/);
      try {
        resolve(JSON.parse(match ? match[0] : raw));
      } catch {
        reject(new ModelError(`Model did not return JSON: ${raw.slice(0, 300)}`));
      }
    });
  });

let provider: Provider = claudeCliProvider;

export function setProvider(p: Provider) {
  provider = p;
}

export function callModel(req: ModelRequest): Promise<unknown> {
  return provider(req);
}
