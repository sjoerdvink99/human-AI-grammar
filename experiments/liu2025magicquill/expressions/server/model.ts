// The single swappable model provider. Every model step (model_1, model_2, model_3) goes through callModel().
// Current provider: the locally installed Claude Code CLI, run headless with --output-format json.

import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export interface ModelImage {
  name: string; // file name the prompt refers to, e.g. "image.png"
  dataUrl: string; // PNG data URL
}

export interface ModelCall {
  role: "model_1" | "model_2" | "model_3";
  prompt: string;
  images: ModelImage[];
  timeoutMs?: number;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional override, e.g. "sonnet"

export function dataUrlToBuffer(dataUrl: string): Buffer {
  const m = /^data:image\/(png|jpeg|webp);base64,(.+)$/s.exec(dataUrl);
  if (!m) throw new Error("expected a base64 image data URL");
  return Buffer.from(m[2], "base64");
}

/** Run one model call and return the model's final text. Images are written to a temp dir the model may Read. */
export async function callModel(call: ModelCall): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "systemx-"));
  try {
    for (const img of call.images) {
      await writeFile(path.join(dir, img.name), dataUrlToBuffer(img.dataUrl));
    }
    const fileList = call.images.map((i) => `- ${path.join(dir, i.name)}`).join("\n");
    const fullPrompt =
      call.images.length > 0
        ? `${call.prompt}\n\nInput image files (open each with the Read tool before answering):\n${fileList}`
        : call.prompt;
    const args = ["-p", fullPrompt, "--output-format", "json", "--allowedTools", "Read"];
    if (CLAUDE_MODEL) args.push("--model", CLAUDE_MODEL);
    const stdout = await run(CLAUDE_BIN, args, dir, call.timeoutMs ?? 240_000);
    return parseCliOutput(stdout);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function parseCliOutput(stdout: string): string {
  let parsed: { result?: unknown; is_error?: boolean; subtype?: string };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`model CLI returned non-JSON output: ${stdout.slice(0, 200)}`);
  }
  if (parsed.is_error || typeof parsed.result !== "string") {
    throw new Error(`model CLI error (${parsed.subtype ?? "unknown"}): ${String(parsed.result ?? "").slice(0, 300)}`);
  }
  return parsed.result;
}

function run(bin: string, args: string[], cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // allow running the CLI from inside a Claude Code session
    const child = spawn(bin, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`model call timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`model CLI exited with ${code}: ${err.slice(0, 300)}`));
      else resolve(out);
    });
  });
}
