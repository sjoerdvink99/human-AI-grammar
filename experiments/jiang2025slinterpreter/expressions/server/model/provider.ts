// The single entry point for language-model calls. Swap the provider here.
// Default: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment.
// MODEL_PROVIDER=offline selects a deterministic keyword fallback (for tests / no CLI).

import { spawn } from "node:child_process";
import os from "node:os";

export interface LanguageModelRequest {
  task: string; // e.g. "model_1 translate"
  system: string;
  prompt: string;
  timeoutMs?: number;
}

export type OfflineHandler = (req: LanguageModelRequest) => string;
const offlineHandlers = new Map<string, OfflineHandler>();
export function registerOfflineHandler(task: string, handler: OfflineHandler) {
  offlineHandlers.set(task, handler);
}

export function providerName(): string {
  return process.env.MODEL_PROVIDER === "offline" ? "offline (keyword fallback)" : "claude-cli";
}

export async function callLanguageModel(req: LanguageModelRequest): Promise<string> {
  if (process.env.MODEL_PROVIDER === "offline") {
    const h = offlineHandlers.get(req.task);
    if (!h) throw new Error(`No offline handler for ${req.task}`);
    return h(req);
  }
  return callClaudeCli(req);
}

function callClaudeCli(req: LanguageModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    req.prompt,
    "--output-format",
    "json",
    "--append-system-prompt",
    req.system,
  ];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    // Run from the temp dir so no project context (CLAUDE.md etc.) is loaded.
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: os.tmpdir(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`claude CLI timed out after ${req.timeoutMs ?? 240000} ms`));
    }, req.timeoutMs ?? 240000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`claude CLI error: ${parsed.result}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`Could not parse claude CLI output: ${out.slice(0, 300)}`));
      }
    });
  });
}

/** Pull the first JSON object out of a model reply (tolerates ```json fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("No JSON object in model reply");
  return JSON.parse(body.slice(start, end + 1));
}
