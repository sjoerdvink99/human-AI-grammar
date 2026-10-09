// The single swappable model provider. Every model step goes through callModel().
// Current implementation: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

export interface ModelImage {
  mediaType: "image/jpeg" | "image/png";
  data: Buffer;
}

export interface ModelRequest {
  system: string;
  user: string;
  images?: ModelImage[];
  timeoutMs?: number;
}

export async function callModel(req: ModelRequest): Promise<string> {
  return callClaudeCli(req);
}

async function callClaudeCli({ system, user, images = [], timeoutMs = 90_000 }: ModelRequest): Promise<string> {
  // The CLI has no image argument in -p/json mode, so images are written to a private temp dir
  // and the model is told to open them with its Read tool (the only tool it is allowed).
  const dir = await mkdtemp(path.join(tmpdir(), "systemx-"));
  try {
    const paths: string[] = [];
    for (const [i, img] of images.entries()) {
      const p = path.join(dir, `image_${i + 1}.${img.mediaType === "image/png" ? "png" : "jpg"}`);
      await writeFile(p, img.data);
      paths.push(p);
    }
    const prompt =
      (paths.length
        ? `First open ${paths.length === 1 ? "this image" : "these images"} with the Read tool: ${paths.join(", ")}\n\n`
        : "") + user;

    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      "-p", prompt,
      "--output-format", "json",
      "--system-prompt", system,
      "--tools", "Read",
      "--allowedTools", "Read",
    ];
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn("claude", args, { env, cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
      let out = "", err = "";
      const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Model timed out")); }, timeoutMs);
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.on("error", (e) => { clearTimeout(timer); reject(e); });
      child.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
    });
    let parsed: { result?: unknown; is_error?: boolean };
    try { parsed = JSON.parse(stdout); } catch { throw new Error("Model returned non-JSON output"); }
    if (parsed.is_error || typeof parsed.result !== "string") throw new Error("Model call failed");
    return parsed.result;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
