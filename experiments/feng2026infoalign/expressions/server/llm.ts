import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The single provider boundary. Every model step in the design calls this function.
 * Currently backed by the local Claude Code CLI (`claude -p --output-format json`).
 * To swap providers, replace the body of `callModel`.
 */
export interface ModelConfig {
  /** design actor: model_1 (story / visual / style reasoning) or model_2 (icon drawing) */
  role: 'model_1' | 'model_2';
  system: string;
  prompt: string;
  model?: string;
  timeoutMs?: number;
}

const DEFAULT_MODEL: Record<ModelConfig['role'], string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet',
  model_2: process.env.MODEL_2 ?? 'sonnet',
};

// Isolated empty working directory so the CLI does not pick up project files.
const WORKDIR = mkdtempSync(join(tmpdir(), 'systemx-llm-'));

export async function callModel(cfg: ModelConfig): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format',
    'json',
    '--model',
    cfg.model ?? DEFAULT_MODEL[cfg.role],
    '--append-system-prompt',
    cfg.system,
    '--tools',
    '',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: WORKDIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, cfg.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out.slice(0, 500)}`));
      }
    });
    child.stdin.write(cfg.prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON object/array from model text. */
export function parseJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('Model returned no JSON');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model, parse JSON, validate; retry once with the validation error on failure. */
export async function callModelJson<T>(cfg: ModelConfig, validate: (raw: unknown) => T): Promise<T> {
  let lastErr: unknown;
  let prompt = cfg.prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ ...cfg, prompt });
      return validate(parseJson(text));
    } catch (e) {
      lastErr = e;
      prompt = `${cfg.prompt}\n\nYour previous answer was invalid (${(e as Error).message}). Return ONLY valid JSON matching the schema.`;
    }
  }
  throw lastErr;
}
