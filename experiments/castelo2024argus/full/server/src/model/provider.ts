/**
 * The single place where model calls happen. Swap the provider by changing this file
 * (or set MODEL_PROVIDER=mock for offline tests).
 *
 * Default provider: the locally installed Claude Code CLI, started without the
 * CLAUDECODE environment variable, with structured output via --json-schema.
 */
import { spawn } from "node:child_process";

export interface ModelCall {
  /** which model role in the design this call implements (model_1, model_2, model_3) */
  role: "model_1" | "model_2" | "model_3";
  system: string;
  prompt: string;
  /** JSON schema for the structured output */
  schema: object;
  /** absolute paths of images the model must look at */
  images?: string[];
  imageDir?: string;
}

export const PROVIDER = process.env.MODEL_PROVIDER ?? "claude-cli";
export const MODEL = process.env.MODEL ?? "haiku";
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 90000);

type MockFn = (call: ModelCall) => unknown;
let mockImpl: MockFn | null = null;
/** Test hook: deterministic outputs when MODEL_PROVIDER=mock. */
export function setMock(fn: MockFn) {
  mockImpl = fn;
}

export async function callModel<T>(call: ModelCall): Promise<T> {
  if (PROVIDER === "mock") {
    if (!mockImpl) throw new Error("mock provider selected but no mock registered");
    return mockImpl(call) as T;
  }
  return callClaudeCli<T>(call);
}

function callClaudeCli<T>(call: ModelCall): Promise<T> {
  const imageText = call.images?.length
    ? `\n\nUse the Read tool to look at these image file(s), in order:\n${call.images.map((p) => `- ${p}`).join("\n")}`
    : "";
  const args = [
    "-p",
    call.prompt + imageText,
    "--output-format",
    "json",
    "--model",
    MODEL,
    "--no-session-persistence",
    "--system-prompt",
    call.system,
    "--json-schema",
    JSON.stringify(call.schema),
    "--tools",
    call.images?.length ? "Read" : "",
  ];
  if (call.images?.length) {
    args.push("--allowedTools", "Read");
    if (call.imageDir) args.push("--add-dir", call.imageDir);
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise<T>((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: call.imageDir ?? process.cwd(), stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${call.role}: claude CLI timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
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
        if (env.is_error) return reject(new Error(`${call.role}: ${env.result ?? "CLI error"}`));
        if (env.structured_output) return resolve(env.structured_output as T);
        // fall back to parsing JSON out of the text result
        const m = String(env.result ?? "").match(/\{[\s\S]*\}/);
        if (m) return resolve(JSON.parse(m[0]) as T);
        reject(new Error(`${call.role}: no structured output`));
      } catch {
        reject(new Error(`${call.role}: claude CLI exited ${code}: ${err.slice(0, 400) || out.slice(0, 400)}`));
      }
    });
  });
}
