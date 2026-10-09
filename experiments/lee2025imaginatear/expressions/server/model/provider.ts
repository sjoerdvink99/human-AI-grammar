// The single model-provider function. Every model step (model_1 … model_12, except model_5
// speech recognition which runs in the browser) goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// spawned with CLAUDECODE removed from the environment. Swap the body of `runClaudeCli`
// for an HTTP API client to change providers.
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

export interface ModelImage {
  name: string; // file name, e.g. "frame_0.png"
  data: Buffer | string; // PNG bytes or SVG text
}

export interface ModelCall<T> {
  /** design role, e.g. "model_4 assign" — used for logging */
  role: string;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  images?: ModelImage[];
  /** extra retries on invalid output (default 1) */
  retries?: number;
  timeoutMs?: number;
}

const MODEL = process.env.SYSTEMX_MODEL || ""; // empty → CLI default
const MAX_PARALLEL = Number(process.env.SYSTEMX_MAX_PARALLEL || 4);
let running = 0;
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const jsonSchema = z.toJSONSchema(call.schema, { io: "input" }) as Record<string, unknown>;
  delete jsonSchema.$schema;
  const retries = call.retries ?? 2;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const t0 = Date.now();
    try {
      const raw = await slot(() =>
        runClaudeCli({
          system: call.system,
          prompt:
            call.prompt +
            (attempt > 0 ? `\n\nYour previous answer was invalid (${String(lastErr).slice(0, 300)}). Follow the schema exactly.` : ""),
          jsonSchema,
          images: call.images ?? [],
          timeoutMs: call.timeoutMs ?? 120_000,
        }),
      );
      const parsed = call.schema.parse(raw);
      console.log(`[${call.role}] ok in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return parsed;
    } catch (e) {
      lastErr = e instanceof z.ZodError ? z.prettifyError(e) : e;
      console.warn(`[${call.role}] attempt ${attempt + 1} failed:`, String(lastErr).slice(0, 400));
    }
  }
  throw new Error(`${call.role} failed: ${String(lastErr).slice(0, 500)}`);
}

interface CliArgs {
  system: string;
  prompt: string;
  jsonSchema: Record<string, unknown>;
  images: ModelImage[];
  timeoutMs: number;
}

function runClaudeCli(a: CliArgs): Promise<unknown> {
  const dir = mkdtempSync(join(tmpdir(), "systemx-"));
  for (const img of a.images) writeFileSync(join(dir, img.name), img.data);
  let prompt = a.prompt;
  if (a.images.length) {
    prompt +=
      `\n\nThe images are files in the current directory. Use the Read tool to look at each of: ` +
      a.images.map((i) => `./${i.name}`).join(", ") +
      `. Do not use any other tool.`;
  }
  const args = [
    "-p",
    prompt,
    "--output-format",
    "json",
    "--json-schema",
    JSON.stringify(a.jsonSchema),
    "--append-system-prompt",
    a.system,
    "--no-session-persistence",
    // isolate from the user's MCP servers / settings: faster start-up, fewer stalls
    "--strict-mcp-config",
    "--setting-sources",
    "",
    "--tools",
    a.images.length ? "Read" : "",
    "--allowedTools",
    "Read",
    "--max-turns",
    String(a.images.length + 6),
  ];
  if (MODEL) args.push("--model", MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    // own process group so a timeout can kill the CLI together with any children it spawned
    const child = spawn("claude", args, { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let out = "";
    let err = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rmSync(dir, { recursive: true, force: true });
      fn();
    };
    const killTree = () => {
      try { if (child.pid) process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ }
    };
    const timer = setTimeout(() => {
      killTree();
      console.warn(`[provider] timeout; stdout=${out.slice(0, 300)} stderr=${err.slice(0, 300)}`);
      finish(() => reject(new Error(`model call timed out after ${a.timeoutMs / 1000}s`)));
    }, a.timeoutMs);
    child.stdout.on("data", (d) => {
      out += d;
      // the CLI occasionally prints its final result but does not exit: finish as soon as a
      // complete result envelope has arrived
      const t = out.trim();
      if (t.endsWith("}")) {
        try {
          const env = JSON.parse(t);
          if (env && env.type === "result") done(0);
        } catch { /* incomplete */ }
      }
    });
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => finish(() => reject(e)));
    const done = (code: number | null) => {
      killTree();
      finish(() => {
        try {
          const env = JSON.parse(out);
          if (env.is_error) return reject(new Error(`CLI error: ${env.result ?? env.subtype}`));
          if (env.structured_output !== undefined && env.structured_output !== null) return resolve(env.structured_output);
          resolve(extractJson(String(env.result ?? "")));
        } catch {
          reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 400)}`));
        }
      });
    };
    child.on("close", (code) => done(code));
    // if lingering grandchildren keep the pipes open, stop waiting shortly after the CLI exits
    child.on("exit", (code) => setTimeout(() => done(code), 2000));
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("no JSON in model output");
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf("}"), body.lastIndexOf("]")) + 1));
}
