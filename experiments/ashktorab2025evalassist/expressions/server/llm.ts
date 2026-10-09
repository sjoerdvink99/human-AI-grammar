// The single provider boundary. Every [model ...] step goes through callModel().
// Swap the implementation here to use a different provider (e.g. an HTTP API).
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ModelCall {
  /** Model alias, e.g. "haiku" | "sonnet" | "opus" (the selected evaluator). */
  model: string;
  system: string;
  prompt: string;
  /** JSON schema for structured output; when given, the parsed object is returned in `json`. */
  schema?: object;
  timeoutMs?: number;
}

export interface ModelResult {
  text: string;
  json?: unknown;
}

// An empty working directory so the CLI does not pick up project files or settings.
const SANDBOX_CWD = mkdtempSync(join(tmpdir(), 'systemx-llm-'));

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 6);
let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

export async function callModel(call: ModelCall): Promise<ModelResult> {
  await acquire();
  try {
    return await runClaudeCli(call);
  } finally {
    release();
  }
}

function runClaudeCli({ model, system, prompt, schema, timeoutMs = 180_000 }: ModelCall): Promise<ModelResult> {
  const args = ['-p', '--output-format', 'json', '--model', model, '--tools', '', '--system-prompt', system];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: SANDBOX_CWD, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed: { result?: string; structured_output?: unknown; is_error?: boolean };
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`Claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new Error(`Claude CLI error: ${String(parsed.result).slice(0, 500)}`));
      const text = parsed.result ?? '';
      let json = parsed.structured_output;
      if (schema && json === undefined) {
        try {
          json = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
        } catch {
          return reject(new Error('Model did not return valid JSON'));
        }
      }
      resolve({ text, json });
    });
    // Prompt via stdin to avoid argument-length limits.
    child.stdin.end(prompt);
  });
}
