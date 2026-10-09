import { spawn } from "node:child_process";

export interface ModelCall {
  /** Role name, for logging (e.g. "train", "translate"). */
  role: string;
  prompt: string;
  /** Working directory; files the model may read must live here. */
  cwd: string;
  /** Allow the model to read files (needed for images). */
  allowRead?: boolean;
  timeoutMs?: number;
}

/**
 * The single provider boundary. Every model step goes through here.
 * Current provider: local Claude Code CLI (`claude -p --output-format json`).
 * Swap the body to use another provider.
 */
export async function callModel(call: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ["-p", call.prompt, "--output-format", "json"];
  if (call.allowRead) args.push("--allowedTools", "Read");
  else args.push("--disallowedTools", "Bash,Edit,Write,Read,WebFetch,WebSearch");
  if (process.env.MODEL) args.push("--model", process.env.MODEL);

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { cwd: call.cwd, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`model ${call.role} timed out`));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  console.log(`[model ${call.role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);

  let envelope: { result?: string; is_error?: boolean };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`unparseable CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error || typeof envelope.result !== "string") {
    throw new Error(`model error: ${String(envelope.result ?? "no result").slice(0, 300)}`);
  }
  return envelope.result;
}

/** Extracts the first JSON object from a model reply (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("no JSON object in model output");
  return JSON.parse(body.slice(start, end + 1));
}
