// The single model-provider function. Swap the body of callModel to change provider.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MODEL = process.env.CLAUDE_MODEL || "haiku";
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);
// Run the CLI from an empty directory so no project CLAUDE.md or settings leak into prompts.
const WORKDIR = mkdtempSync(join(tmpdir(), "systemx-model-"));

const SYSTEM =
  "You are the language model component of an argumentative writing assistant. " +
  "Follow the instructions exactly and reply with only the requested JSON, no prose, no code fences.";

// Simple semaphore so parallel component prompts do not spawn unbounded processes.
let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

/** Send one prompt to the model and return its text reply. */
export async function callModel(prompt: string): Promise<string> {
  await acquire();
  try {
    return await runClaude(prompt);
  } finally {
    release();
  }
}

function runClaude(prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--model", MODEL,
    "--tools", "",
    "--no-session-persistence",
    "--system-prompt", SYSTEM,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: WORKDIR, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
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
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? parsed.subtype}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
