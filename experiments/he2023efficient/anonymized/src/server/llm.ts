// The single provider boundary: every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, re-implement this function; callers only rely on its signature.
import { spawn } from "node:child_process";

export interface ModelCall {
  role: string; // which design actor/operation is calling, e.g. "model_1 train"
  system: string;
  prompt: string;
  schema: object; // JSON Schema of the expected structured output
  timeoutMs?: number;
}

export async function callModel<T>(call: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p",
    "--output-format", "json",
    "--json-schema", JSON.stringify(call.schema),
    "--system-prompt", call.system,
    "--tools", "",
    "--model", process.env.CLAUDE_MODEL ?? "sonnet",
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, cwd: process.env.CLAUDE_CWD ?? "/tmp" });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`${call.role}: model call timed out`)); }, call.timeoutMs ?? 240_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${call.role}: claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(call.prompt);
  });
  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output`);
  }
  if (envelope.is_error) throw new Error(`${call.role}: ${envelope.result ?? "model error"}`);
  let data = envelope.structured_output;
  if (data === undefined && envelope.result) {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) data = JSON.parse(m[0]);
  }
  if (data === undefined) throw new Error(`${call.role}: no structured output`);
  console.log(`[model] ${call.role} finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return data as T;
}
