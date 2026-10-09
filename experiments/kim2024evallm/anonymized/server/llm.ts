// The single provider function. Every model step (model_1..model_4) goes through callModel().
// Swap the body to use a different provider (e.g. the Anthropic API) without touching callers.
import { spawn } from "node:child_process";
import type { ModelName } from "../shared/types";

export interface ModelCall {
  model: ModelName;
  system: string;
  prompt: string;
  /** JSON Schema for structured output; when given, the parsed object is returned in `json`. */
  schema?: object;
  timeoutMs?: number;
}

export interface ModelResult {
  text: string;
  json?: unknown;
  costUsd?: number;
  durationMs?: number;
}

export async function callModel(call: ModelCall): Promise<ModelResult> {
  const args = [
    "-p", call.prompt,
    "--output-format", "json",
    "--model", call.model,
    "--tools", "",
    "--system-prompt", call.system || "You are a helpful assistant.",
  ];
  if (call.schema) args.push("--json-schema", JSON.stringify(call.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const raw = await new Promise<string>((resolve, reject) => {
    const child = spawn("claude", args, { env, cwd: process.env.MODEL_CWD || "/tmp", stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("model call timed out")); }, call.timeoutMs ?? 180_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let parsed: any;
  try { parsed = JSON.parse(raw); } catch { throw new Error(`unparseable CLI output: ${raw.slice(0, 300)}`); }
  if (parsed.is_error) throw new Error(`model error: ${String(parsed.result ?? parsed.subtype).slice(0, 300)}`);

  const text: string = parsed.result ?? "";
  let json: unknown = parsed.structured_output;
  if (call.schema && json === undefined) {
    const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (m) { try { json = JSON.parse(m[0]); } catch { /* fallthrough */ } }
    if (json === undefined) throw new Error("model did not return valid JSON");
  }
  return { text, json, costUsd: parsed.total_cost_usd, durationMs: parsed.duration_ms };
}
