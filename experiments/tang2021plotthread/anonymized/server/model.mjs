// The single swappable model provider. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from "node:child_process";

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180000);

/**
 * @param {string} prompt full prompt text
 * @param {{system?: string}} [opts]
 * @returns {Promise<string>} the model's text answer
 */
export function callModel(prompt, opts = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE; // allow nesting the CLI inside a Claude Code session
  const args = ["-p", "--output-format", "json"];
  if (opts.system) args.push("--append-system-prompt", opts.system);
  if (process.env.SKETCHLENS_MODEL) args.push("--model", process.env.SKETCHLENS_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error("Model call timed out"));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${err || out}`.slice(0, 800)));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? "unknown"}`));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object out of a model answer (tolerates code fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("Model answer contained no JSON object");
  return JSON.parse(body.slice(start, end + 1));
}
