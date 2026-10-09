// The single provider boundary for every `[model …]` step in the design.
// Swap the body of `callModel` to change provider (e.g. the Anthropic SDK) — nothing else depends on it.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelPrompt {
  system: string;
  user: string;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const MODEL = process.env.CLAUDE_MODEL; // optional, e.g. "sonnet"
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240_000);
// Run outside the project so the CLI does not pick up project files or instructions.
const WORKDIR = path.join(tmpdir(), 'system-x-model');
mkdirSync(WORKDIR, { recursive: true });

/** Call the model with a composed prompt and return its text output. */
export async function callModel(prompt: ModelPrompt): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', prompt.system];
  if (MODEL) args.push('--model', MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { cwd: WORKDIR, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start Claude CLI (${CLAUDE_BIN}): ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed: { result?: string; is_error?: boolean } | undefined;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`Claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed?.is_error || typeof parsed?.result !== 'string') {
        return reject(new Error(`Model error: ${String(parsed?.result ?? err).slice(0, 500)}`));
      }
      resolve(parsed.result);
    });
    child.stdin.write(prompt.user);
    child.stdin.end();
  });
}

/** Pull the first JSON value out of a model reply (tolerates code fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fence ? fence[1] : text;
  try {
    return JSON.parse(candidate.trim());
  } catch {
    /* fall through */
  }
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error('Model reply contained no JSON');
  const open = candidate[start];
  const close = open === '{' ? '}' : ']';
  const end = candidate.lastIndexOf(close);
  if (end <= start) throw new Error('Model reply contained incomplete JSON');
  return JSON.parse(candidate.slice(start, end + 1));
}
