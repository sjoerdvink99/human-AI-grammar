/**
 * The single model-provider boundary. Every model step in the design
 * ([model generate]~ in P7/P9, [model modify]~ in P8) goes through callModel().
 * Swap this implementation to change provider.
 *
 * Current provider: the locally installed Claude Code CLI
 * (`claude -p --output-format json`), started with CLAUDECODE removed.
 * Images are passed as PNG files in a temporary directory that the CLI may Read.
 */
import { spawn } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export interface ModelImage {
  /** file-safe name, e.g. "r12_edges" */
  name: string;
  /** data:image/png;base64,... */
  dataUrl: string;
}

export interface ModelRequest {
  system: string;
  prompt: string;
  images?: ModelImage[];
  timeoutMs?: number;
}

export interface ModelResponse {
  text: string;
  costUsd?: number;
  durationMs?: number;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional override

export async function callModel(req: ModelRequest): Promise<ModelResponse> {
  const dir = await mkdtemp(path.join(tmpdir(), "systemx-"));
  try {
    const files: string[] = [];
    for (const img of req.images ?? []) {
      const m = /^data:image\/png;base64,(.+)$/.exec(img.dataUrl);
      if (!m) throw new Error(`image ${img.name} is not a PNG data URL`);
      const safe = img.name.replace(/[^a-z0-9_-]/gi, "_");
      const file = path.join(dir, `${safe}.png`);
      await writeFile(file, Buffer.from(m[1], "base64"));
      files.push(`- ${img.name}: ${file}`);
    }
    const fullPrompt =
      (files.length
        ? `Use the Read tool to look at each of these image files before answering:\n${files.join("\n")}\n\n`
        : "") + req.prompt;

    const args = [
      "-p",
      fullPrompt,
      "--output-format",
      "json",
      "--append-system-prompt",
      req.system,
      "--allowedTools",
      "Read",
      "--add-dir",
      dir,
    ];
    if (CLAUDE_MODEL) args.push("--model", CLAUDE_MODEL);

    const env = { ...process.env };
    delete env.CLAUDECODE;

    const stdout = await run(CLAUDE_BIN, args, env, dir, req.timeoutMs ?? 240_000);
    let parsed: { result?: string; is_error?: boolean; total_cost_usd?: number; duration_ms?: number };
    try {
      parsed = JSON.parse(stdout);
    } catch {
      throw new Error("Model CLI returned non-JSON output");
    }
    if (parsed.is_error || typeof parsed.result !== "string") {
      throw new Error(`Model call failed: ${String(parsed.result ?? "no result").slice(0, 300)}`);
    }
    return { text: parsed.result, costUsd: parsed.total_cost_usd, durationMs: parsed.duration_ms };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv, cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Model call timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`Model CLI exited ${code}: ${err.slice(0, 300)}`));
      else resolve(out);
    });
  });
}
