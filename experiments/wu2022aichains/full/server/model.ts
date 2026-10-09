// The single model-provider function. Every model step in the design goes through callModel().
// Swap the body of this function to use a different provider (e.g. an HTTP API).
import { spawn } from "node:child_process";

export interface ModelOptions {
  system?: string;
  timeoutMs?: number;
}

const MODEL = process.env.MODEL || "sonnet";
const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";

export async function callModel(prompt: string, opts: ModelOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE; // allow nested invocation of the CLI

  const args = ["-p", "--output-format", "json", "--model", MODEL, "--no-session-persistence", "--tools", ""];
  if (opts.system) args.push("--system-prompt", opts.system);

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ["pipe", "pipe", "pipe"], cwd: process.env.TMPDIR || "/tmp" });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Model call timed out"));
    }, opts.timeoutMs ?? 180_000);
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
        if (parsed.is_error) return reject(new Error(String(parsed.result || "Model error")));
        resolve(String(parsed.result ?? "").trim());
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}
