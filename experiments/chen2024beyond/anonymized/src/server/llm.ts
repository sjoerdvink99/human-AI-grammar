// The single provider boundary. Every model step goes through callModel().
// Default provider: the local Claude Code CLI (`claude -p --output-format json`), started with
// CLAUDECODE removed from the environment. Swap the provider by replacing `cliProvider`.
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

export interface ModelRequest {
  role: "model_1" | "model_2";
  system: string;
  prompt: string;
  timeoutMs?: number;
}

export type Provider = (req: ModelRequest) => Promise<string>;

const MODEL_BY_ROLE: Record<ModelRequest["role"], string | undefined> = {
  model_1: process.env.MODEL_1 || undefined, // analyst / writer
  model_2: process.env.MODEL_2 || undefined, // illustrator
};

const cliProvider: Provider = (req) =>
  new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ["-p", "--output-format", "json", "--tools", "", "--system-prompt", req.system];
    const model = MODEL_BY_ROLE[req.role];
    if (model) args.push("--model", model);
    const child = spawn(process.env.CLAUDE_BIN || "claude", args, { env, cwd: tmpdir(), stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("model call timed out")); }, req.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? "model error")));
        resolve(String(parsed.result ?? ""));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(req.prompt);
  });

let provider: Provider = cliProvider;
export function setProvider(p: Provider) { provider = p; }

export async function callModel(req: ModelRequest): Promise<string> {
  return provider(req);
}

/** Extracts the first JSON value from a model reply (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  const open = body[start];
  const close = open === "{" ? "}" : "]";
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Calls the model expecting JSON; validates with `check`, retries once with the error. */
export async function callModelJson<T>(req: ModelRequest, check: (x: unknown) => T): Promise<T> {
  let lastErr = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? req.prompt : `${req.prompt}\n\nYour previous reply was invalid: ${lastErr}\nReply again with ONLY valid JSON.`;
    const text = await callModel({ ...req, prompt });
    try {
      return check(extractJson(text));
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  throw new Error(`model output failed validation: ${lastErr}`);
}
