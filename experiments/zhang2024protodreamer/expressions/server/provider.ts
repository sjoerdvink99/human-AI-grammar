// The single model-provider function. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap this function to change provider.
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelCall {
  /** Which design role is calling (model_1, model_2, model_3) — for logs. */
  role: string;
  system: string;
  prompt: string;
  timeoutMs?: number;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional override

export async function callModel({ role, system, prompt, timeoutMs = 300_000 }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", system,
  ];
  if (CLAUDE_MODEL) args.push("--model", CLAUDE_MODEL);

  const started = Date.now();
  return new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${role}: model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(new Error(`${role}: could not start '${CLAUDE_BIN}': ${e.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      console.log(`[${role}] claude exited ${code} in ${((Date.now() - started) / 1000).toFixed(1)}s`);
      try {
        const parsed = JSON.parse(out) as { result?: string; is_error?: boolean; subtype?: string };
        if (parsed.is_error || typeof parsed.result !== "string") {
          return reject(new Error(`${role}: model error (${parsed.subtype ?? "unknown"}): ${parsed.result ?? err}`));
        }
        resolve(parsed.result);
      } catch {
        reject(new Error(`${role}: unexpected CLI output (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
