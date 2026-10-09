/**
 * The single provider boundary for every model step in the design.
 * Swap the body of `callModel` to change provider (e.g. Anthropic API, a local CLIP).
 *
 * Current provider: the locally installed Claude Code CLI
 *   claude -p <prompt> --output-format json --json-schema <schema>
 * started with the CLAUDECODE environment variable removed.
 */
import { spawn } from "node:child_process";
import { z } from "zod";

export type ModelRole = "model_1" | "model_2" | "model_3";

/** Per-role configuration: the design treats model_1/2/3 as distinct models. */
const ROLE_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  model_1: {
    model: process.env.MODEL_1 ?? "sonnet",
    system:
      "You are a vision object-extraction component inside a software pipeline. " +
      "You only read the image files you are told to read and answer with the requested JSON.",
  },
  model_2: {
    model: process.env.MODEL_2 ?? "haiku",
    system:
      "You are a vision-language encoder and scorer inside a software pipeline. " +
      "You map images and short texts onto fixed descriptor scales and score relevance. " +
      "Be consistent: the same visual property must get the same score for images and for text. " +
      "Only read the files you are told to read and answer with the requested JSON.",
  },
  model_3: {
    model: process.env.MODEL_3 ?? "haiku",
    system:
      "You are a text generator inside a software pipeline that helps people define visual concepts. " +
      "Answer with the requested JSON only.",
  },
};

export interface CallOptions<T> {
  /** zod schema the output is validated against */
  schema: z.ZodType<T>;
  /** JSON schema passed to the CLI for structured output */
  jsonSchema: object;
  /** directory the model may read image files from */
  readDir?: string;
  timeoutMs?: number;
}

let active = 0;
const queue: (() => void)[] = [];
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

export async function callModel<T>(role: ModelRole, prompt: string, opts: CallOptions<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await slot(() => runClaude(role, prompt, opts));
      return opts.schema.parse(raw);
    } catch (e) {
      lastErr = e;
      console.warn(`[${role}] attempt ${attempt + 1} failed:`, (e as Error).message.slice(0, 300));
    }
  }
  throw lastErr;
}

function runClaude(role: ModelRole, prompt: string, opts: CallOptions<unknown>): Promise<unknown> {
  const cfg = ROLE_CONFIG[role];
  const args = [
    "-p",
    prompt,
    "--output-format",
    "json",
    "--model",
    cfg.model,
    "--append-system-prompt",
    cfg.system,
    "--json-schema",
    JSON.stringify(opts.jsonSchema),
    "--no-session-persistence",
  ];
  if (opts.readDir) args.push("--allowedTools", "Read", "--add-dir", opts.readDir);
  else args.push("--disallowedTools", "Read Bash Edit Write Glob Grep WebFetch WebSearch");

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: opts.readDir ?? process.cwd(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${role} timed out`));
    }, opts.timeoutMs ?? 180_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`claude error: ${env.result ?? env.subtype}`));
        if (env.structured_output !== undefined) return resolve(env.structured_output);
        // fall back to parsing JSON from the text result
        const text: string = env.result ?? "";
        const m = text.match(/\{[\s\S]*\}/);
        if (!m) return reject(new Error("no JSON in model result"));
        resolve(JSON.parse(m[0]));
      } catch (e) {
        reject(new Error(`claude exited ${code}: ${(e as Error).message} ${err.slice(0, 200)} ${out.slice(0, 200)}`));
      }
    });
  });
}
