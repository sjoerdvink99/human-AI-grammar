// The single provider function for every model step. Swap this out to change provider.
import { spawn } from "node:child_process";

export interface ModelRequest {
  system: string;
  prompt: string;
  schema: object; // JSON Schema for structured output
  model?: string; // provider-specific model alias
  timeoutMs?: number;
}

/** Call the local Claude Code CLI in print mode and return its structured JSON output. */
export function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    "-p", req.prompt,
    "--output-format", "json",
    "--json-schema", JSON.stringify(req.schema),
    "--system-prompt", req.system,
    "--tools", "",
    ...(req.model ? ["--model", req.model] : []),
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? "claude", args, { env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGTERM"); reject(new Error("Model call timed out")); }, req.timeoutMs ?? 120_000);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? "unknown"}`));
        if (parsed.structured_output !== undefined) return resolve(parsed.structured_output as T);
        // fall back to parsing the text result as JSON
        const m = String(parsed.result ?? "").match(/\{[\s\S]*\}/);
        if (m) return resolve(JSON.parse(m[0]) as T);
        reject(new Error("Model returned no structured output"));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${err.slice(0, 500) || out.slice(0, 500)}`));
      }
    });
  });
}
