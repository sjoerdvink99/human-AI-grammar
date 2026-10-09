// The single entry point for every generative model step (model_1, model_2, model_3).
// Provider: the locally installed Claude Code CLI. Swap the body of callModel to change provider.
import { spawn } from "node:child_process";
import os from "node:os";

export type ModelRole = "model_1" | "model_2" | "model_3";

export interface ModelRequest {
  role: ModelRole;
  system: string; // the preamble for this operation
  prompt: string; // composed prompt
  schema: object; // JSON schema the output must follow
  imagePaths?: string[]; // local image files the model may read (model_1 captioning)
  imageDir?: string;
}

const MODEL_FOR_ROLE: Record<ModelRole, string | undefined> = {
  model_1: process.env.MODEL_1, // vision captioner
  model_2: process.env.MODEL_2, // general LLM (narration, planning, overview, ideas, storyboard, trimming)
  model_3: process.env.MODEL_3, // action → function-call translator
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const args = [
    "-p",
    req.prompt,
    "--output-format",
    "json",
    "--no-session-persistence",
    "--system-prompt",
    req.system,
    "--json-schema",
    JSON.stringify(req.schema),
  ];
  if (req.imagePaths?.length) {
    args.push("--tools", "Read", "--allowedTools", "Read");
    if (req.imageDir) args.push("--add-dir", req.imageDir);
  } else {
    args.push("--tools", "");
  }
  const model = MODEL_FOR_ROLE[req.role];
  if (model) args.push("--model", model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, {
      env,
      cwd: req.imageDir ?? os.tmpdir(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`${req.role} timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result ?? "unknown"}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  return parseJsonLoose<T>(envelope.result ?? "");
}

export function parseJsonLoose<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error(`No JSON in model output: ${text.slice(0, 200)}`);
  return JSON.parse(body.slice(start)) as T;
}
