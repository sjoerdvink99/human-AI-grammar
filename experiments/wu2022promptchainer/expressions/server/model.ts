// The single provider boundary for every model step in the design.
// Swap the body of `callModel` to use another provider (e.g. the Anthropic SDK).
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type ModelRole = "model_1" | "model_2";

export interface ModelRequest {
  role: ModelRole;
  system?: string;
  prompt: string;
}

export interface ModelResponse {
  text: string;
  model: string;
  durationMs: number;
}

/** model_1 = general generator; model_2 = separate, lighter judge/classifier (design P8). */
const ROLE_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  model_1: {
    model: process.env.MODEL_1 ?? "sonnet",
    system:
      "You are one step inside a prompt chain. Follow the instruction exactly and output only the requested content: no preamble, no explanations, no markdown code fences unless asked.",
  },
  model_2: {
    model: process.env.MODEL_2 ?? "haiku",
    system:
      "You are a strict content classifier inside a prompt chain. Answer with only the requested label.",
  },
};

// A neutral, empty working directory so the CLI does not pick up any project context.
const SCRATCH = mkdtempSync(join(tmpdir(), "systemx-model-"));

export function callModel(req: ModelRequest): Promise<ModelResponse> {
  const cfg = ROLE_CONFIG[req.role] ?? ROLE_CONFIG.model_1;
  const system = req.system ? `${cfg.system}\n\n${req.system}` : cfg.system;
  const args = [
    "-p",
    "--output-format", "json",
    "--model", cfg.model,
    "--system-prompt", system,
    "--tools", "",
    "--no-session-persistence",
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();

  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: SCRATCH, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Model call timed out after 180s"));
    }, 180_000);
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
        if (parsed.is_error || parsed.subtype !== "success") {
          return reject(new Error(`Model error: ${parsed.result ?? parsed.subtype ?? "unknown"}`));
        }
        resolve({
          text: String(parsed.result ?? "").trim(),
          model: Object.keys(parsed.modelUsage ?? {})[0] ?? cfg.model,
          durationMs: Date.now() - started,
        });
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 800)));
      }
    });
    child.stdin.end(req.prompt);
  });
}
