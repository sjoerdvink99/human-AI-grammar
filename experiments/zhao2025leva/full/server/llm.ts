// The single model provider function. Every [model …] step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel(); callers only depend on its signature.
import { spawn } from "node:child_process";
import { z } from "zod";

export interface ModelRequest<T> {
  /** short name of the design operation, for logs, e.g. "P2 model select" */
  step: string;
  system: string;
  prompt: string;
  /** JSON Schema passed to the provider for structured output */
  jsonSchema: object;
  /** zod schema used to validate the output on our side */
  validate: z.ZodType<T>;
  timeoutMs?: number;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN || "claude";
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional, e.g. "sonnet"

function runClaude(system: string, prompt: string, jsonSchema: object, timeoutMs: number): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format",
    "json",
    "--no-session-persistence",
    "--tools",
    "",
    "--system-prompt",
    system,
    "--json-schema",
    JSON.stringify(jsonSchema),
  ];
  if (CLAUDE_MODEL) args.push("--model", CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`model error: ${String(envelope.result).slice(0, 500)}`));
        if (envelope.structured_output !== undefined) return resolve(envelope.structured_output);
        resolve(extractJson(String(envelope.result ?? "")));
      } catch (e) {
        reject(new Error(`could not parse model output: ${(e as Error).message}`));
      }
    });
    // prompt goes over stdin so long contexts don't hit argv limits
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  return JSON.parse(body.slice(start));
}

/** Call the model with typed input and validated, typed output. Retries once on invalid output. */
export async function callModel<T>(req: ModelRequest<T>): Promise<T> {
  const timeout = req.timeoutMs ?? 180_000;
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    try {
      const raw = await runClaude(req.system, req.prompt, req.jsonSchema, timeout);
      const parsed = req.validate.safeParse(raw);
      if (parsed.success) {
        console.log(`[model] ${req.step} ok in ${Date.now() - t0} ms`);
        return parsed.data;
      }
      lastError = new Error(`invalid model output: ${parsed.error.message.slice(0, 400)}`);
    } catch (e) {
      lastError = e;
    }
    console.warn(`[model] ${req.step} attempt ${attempt + 1} failed: ${(lastError as Error).message}`);
  }
  throw lastError;
}
