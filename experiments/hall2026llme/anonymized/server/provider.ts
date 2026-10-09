// The single model-provider boundary. Swap this function to change provider.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SANDBOX = mkdtempSync(join(tmpdir(), "analogy-studio-"));
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

/** Send a prompt, get the model's text reply. Uses the local Claude Code CLI. */
export function callModel(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ["-p", "--output-format", "json", "--tools", ""];
    if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
    const child = spawn("claude", args, { env, cwd: SANDBOX, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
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
        if (parsed.is_error || typeof parsed.result !== "string") {
          return reject(new Error(`Model error: ${parsed.result ?? parsed.subtype ?? "unknown"}`));
        }
        resolve(parsed.result);
      } catch {
        reject(new Error(`claude exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
