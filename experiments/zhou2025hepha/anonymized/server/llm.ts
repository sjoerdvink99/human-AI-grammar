// The single model entry point. Swap the provider by replacing the body of callModel().
// Current provider: the locally installed Claude Code CLI in print mode.
import { spawn } from "node:child_process";

export interface ModelRequest {
  prompt: string;
  /** Absolute paths of image files the model must look at. */
  images?: string[];
  /** Directory the model may read files from (images live here). */
  readDir?: string;
  timeoutMs?: number;
}

/** Calls the model and returns the parsed JSON object from its answer. */
export async function callModel<T = unknown>(req: ModelRequest): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await runClaudeCli(req);
      return extractJson(text) as T;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

function runClaudeCli(req: ModelRequest): Promise<string> {
  const imageBlock = req.images?.length
    ? `\n\nUse the Read tool to view each of these image files before answering:\n${req.images.map((p) => `- ${p}`).join("\n")}\n`
    : "";
  const prompt = `${req.prompt}${imageBlock}\n\nRespond with a single JSON object only, no prose, no code fences.`;
  const args = ["-p", "--output-format", "json", "--allowedTools", "Read"];
  if (req.readDir) args.push("--add-dir", req.readDir);
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, {
      env,
      cwd: req.readDir ?? process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("model call timed out"));
    }, req.timeoutMs ?? 300_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out) as { result?: string; is_error?: boolean };
        if (envelope.is_error || typeof envelope.result !== "string")
          return reject(new Error(`claude error: ${out.slice(0, 500)}`));
        resolve(envelope.result);
      } catch {
        reject(new Error(`unparseable CLI output: ${out.slice(0, 500)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error(`no JSON object in model output: ${text.slice(0, 300)}`);
  return JSON.parse(body.slice(start, end + 1));
}
