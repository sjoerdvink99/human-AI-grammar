// The single provider boundary: every [model …] step calls callModel().
// Implementation: the locally installed Claude Code CLI in print mode with structured output.
// To swap provider, replace the body of callModel (e.g. with an SDK call) and keep the signature.
import { spawn } from "node:child_process";
import { z } from "zod";

export interface ModelCall<T extends z.ZodTypeAny> {
  /** which design operation this call implements, for logs */
  op: string;
  system: string;
  prompt: string;
  schema: T;
}

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

function runClaude(args: string[], stdin: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // required so the CLI can start from inside a Claude Code session
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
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
    child.stdin.end(stdin);
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("model returned no JSON");
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf("}"), body.lastIndexOf("]")) + 1));
}

export async function callModel<T extends z.ZodTypeAny>(call: ModelCall<T>): Promise<z.infer<T>> {
  const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(call.schema) as Record<string, unknown>;
  const args = [
    "-p",
    "--output-format",
    "json",
    "--no-session-persistence",
    "--tools",
    "",
    "--system-prompt",
    call.system,
    "--json-schema",
    JSON.stringify(jsonSchema),
  ];
  if (process.env.CLAUDE_MODEL) args.push("--model", process.env.CLAUDE_MODEL);

  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const started = Date.now();
    try {
      const raw = await runClaude(args, call.prompt);
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
      const value = envelope.structured_output ?? extractJson(String(envelope.result ?? ""));
      const parsed = call.schema.parse(value);
      console.log(`[model ${call.op}] ok in ${Date.now() - started} ms`);
      return parsed;
    } catch (e) {
      lastError = e;
      console.warn(`[model ${call.op}] attempt ${attempt} failed: ${(e as Error).message}`);
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** run async jobs with bounded concurrency, preserving order */
export async function mapLimit<A, B>(items: A[], limit: number, fn: (a: A) => Promise<B>): Promise<B[]> {
  const out: B[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
