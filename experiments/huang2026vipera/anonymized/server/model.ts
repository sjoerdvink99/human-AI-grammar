// The single provider boundary. Every model step in the design goes through
// callModel(); swap this function to change provider.
//
// Current provider: the locally installed Claude Code CLI
//   claude -p --output-format json [--json-schema …] --model <m> --tools ""
// started with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  /** model alias: haiku | sonnet | opus (or a full model id) */
  model: string;
  system: string;
  prompt: string;
  /** JSON schema for structured output; when given, `json` is returned. */
  schema?: object;
  timeoutMs?: number;
}

export interface ModelResponse<T = unknown> {
  text: string;
  json?: T;
  costUsd?: number;
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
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

export async function callModel<T = unknown>(req: ModelRequest): Promise<ModelResponse<T>> {
  await acquire();
  try {
    return await runClaude<T>(req);
  } finally {
    release();
  }
}

function runClaude<T>(req: ModelRequest): Promise<ModelResponse<T>> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', req.model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', req.system,
  ];
  if (req.schema) args.push('--json-schema', JSON.stringify(req.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir() });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${(req.timeoutMs ?? 240000) / 1000}s`));
    }, req.timeoutMs ?? 240000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let out: any;
      try {
        out = JSON.parse(stdout);
      } catch {
        return reject(new Error(`claude exited ${code}: ${(stderr || stdout).slice(0, 500)}`));
      }
      if (out.is_error) return reject(new Error(`Model error: ${String(out.result ?? out.subtype).slice(0, 500)}`));
      const text: string = typeof out.result === 'string' ? out.result : '';
      let json: T | undefined = out.structured_output;
      if (req.schema && json === undefined) json = parseJsonLoose<T>(text);
      if (req.schema && json === undefined) return reject(new Error('Model did not return valid JSON'));
      resolve({ text, json, costUsd: out.total_cost_usd });
    });
    child.stdin.end(req.prompt);
  });
}

export function parseJsonLoose<T>(text: string): T | undefined {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) return undefined;
  try {
    return JSON.parse(candidate.slice(start));
  } catch {
    const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {
      return undefined;
    }
  }
}
