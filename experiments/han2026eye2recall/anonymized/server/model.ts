// The single model-provider seam. Every model_1 call (generate~) goes through callModel.
// Swap the body of callModel to use another provider (e.g. the Anthropic SDK) without touching callers.
import { spawn } from "node:child_process";
import os from "node:os";

export interface ModelRequest {
  /** model role from the design: model_1 = tutor generator */
  role: "model_1";
  system: string;
  prompt: string;
  /** when true, the reply must be a JSON object; it is parsed and returned as `json` */
  json?: boolean;
}

export interface ModelResponse {
  text: string;
  json?: unknown;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? "claude";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? "sonnet";
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 120_000);

function runClaude(fullPrompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ["-p", "--output-format", "json", "--model", CLAUDE_MODEL];
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("model call timed out"));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const parsed = JSON.parse(out) as { result?: string; is_error?: boolean };
        if (parsed.is_error) return reject(new Error(`claude error: ${parsed.result}`));
        resolve((parsed.result ?? "").trim());
      } catch {
        reject(new Error("could not parse claude CLI output"));
      }
    });
    child.stdin.end(fullPrompt);
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("model reply contained no JSON object");
  return JSON.parse(candidate.slice(start, end + 1));
}

export async function callModel(req: ModelRequest): Promise<ModelResponse> {
  const full =
    `${req.system}\n\n` +
    (req.json ? "Respond with a single JSON object only, no prose, no code fences.\n\n" : "") +
    req.prompt;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await runClaude(full);
      if (!req.json) return { text };
      return { text, json: extractJson(text) };
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
