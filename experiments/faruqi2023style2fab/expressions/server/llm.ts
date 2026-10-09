// The single place where model calls happen. Swap the provider by replacing callModel().
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCall {
  system: string;
  prompt: string;
  /** JSON Schema for structured output. */
  schema?: object;
  timeoutMs?: number;
}

export interface ModelResponse {
  text: string;
  json?: unknown;
}

/**
 * Calls the locally installed Claude Code CLI in print mode with JSON output.
 * CLAUDECODE is removed from the environment so the CLI can start from inside a Claude session.
 */
export async function callModel(call: ModelCall): Promise<ModelResponse> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', call.system];
  if (process.env.MODEL_NAME) args.push('--model', process.env.MODEL_NAME);
  if (call.schema) args.push('--json-schema', JSON.stringify(call.schema));

  const bin = process.env.CLAUDE_BIN ?? 'claude';
  return new Promise((resolve, reject) => {
    // Run from a neutral directory so the CLI does not pick up project context.
    const child = spawn(bin, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, call.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start Claude CLI (${bin}): ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed: any;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`Claude CLI exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new Error(`Model error: ${String(parsed.result ?? parsed.subtype)}`));
      const text = String(parsed.result ?? '');
      let json: unknown = parsed.structured_output;
      if (json === undefined && call.schema) json = extractJson(text);
      resolve({ text, json });
    });
    child.stdin.end(call.prompt);
  });
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) return undefined;
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch {
    return undefined;
  }
}
