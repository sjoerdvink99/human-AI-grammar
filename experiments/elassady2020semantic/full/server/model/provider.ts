// The single model-provider function. Swap this file to use a different provider.
// Default: the locally installed Claude Code CLI in print mode with JSON output and a JSON schema.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface ModelCall {
  step: string; // e.g. 'model_1 extract'
  system: string;
  prompt: string;
  schema: object; // JSON schema of the expected output
  timeoutMs?: number;
}

export interface ModelResult<T> {
  output: T;
  source: 'model' | 'cache';
}

const CACHE_DIR = path.resolve('data/model_cache');

function cacheKey(call: ModelCall): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([call.step, call.system, call.prompt, call.schema, process.env.CLAUDE_MODEL ?? '']))
    .digest('hex')
    .slice(0, 32);
}

/**
 * Call the model and validate its output. Validated responses are cached by a hash of the full input, so the same input yields the same output
 * (this is what makes the topic model behave deterministically for an unchanged corpus and weights).
 */
export async function callModel<T>(call: ModelCall, validate: (raw: unknown) => T): Promise<ModelResult<T>> {
  const key = cacheKey(call);
  const file = path.join(CACHE_DIR, `${key}.json`);
  if (process.env.MODEL_CACHE !== 'off' && fs.existsSync(file)) {
    try {
      return { output: validate(JSON.parse(fs.readFileSync(file, 'utf8'))), source: 'cache' };
    } catch {
      fs.rmSync(file, { force: true });
    }
  }
  let raw = await runClaudeCli<unknown>(call);
  let output: T;
  try {
    output = validate(raw);
  } catch (e) {
    // one retry, telling the model what was wrong with its output
    raw = await runClaudeCli<unknown>({
      ...call,
      prompt: `${call.prompt}\n\nYour previous answer was rejected: ${(e as Error).message}. Follow the rules exactly.`,
    });
    output = validate(raw);
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(raw));
  return { output, source: 'model' };
}

function runClaudeCli<T>(call: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(call.schema),
    '--system-prompt', call.system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const bin = process.env.CLAUDE_BIN ?? 'claude';
  return new Promise((resolve, reject) => {
    // run outside the repo so no project instructions are picked up
    const child = spawn(bin, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${call.step}: model call timed out`));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`${call.step}: could not start Claude CLI (${e.message})`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(stdout);
        if (env.is_error) throw new Error(env.result || env.subtype || 'model error');
        if (env.structured_output !== undefined && env.structured_output !== null) return resolve(env.structured_output as T);
        resolve(parseJsonLoose(env.result) as T);
      } catch (e) {
        reject(new Error(`${call.step}: ${(e as Error).message} (exit ${code}) ${stderr.slice(0, 300)}`));
      }
    });
    child.stdin.end(call.prompt);
  });
}

export function parseJsonLoose(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}
