// The single place where model calls happen. Swap the provider by replacing `runProvider`.
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { ModelName } from '../shared/types.ts';

export interface ModelCall<T> {
  /** Which role in the design this call plays, e.g. "model_1 generate". Used for logging. */
  role: string;
  system: string;
  prompt: string;
  /** Absolute paths of PNG/JPEG images the model must look at. */
  images?: string[];
  model?: ModelName;
  /** Validate and coerce the parsed JSON; throw to reject (triggers one retry). */
  validate: (value: unknown) => T;
  timeoutMs?: number;
}

const DEFAULT_MODEL = (process.env.MODEL_DEFAULT as ModelName) || 'sonnet';

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const extra =
      attempt === 0
        ? ''
        : `\n\nYour previous answer was rejected: ${String((lastErr as Error)?.message ?? lastErr).slice(0, 400)}. Answer again with valid JSON only.`;
    try {
      const text = await runProvider({ ...call, prompt: call.prompt + extra });
      return call.validate(parseJson(text));
    } catch (e) {
      lastErr = e;
      console.warn(`[${call.role}] attempt ${attempt + 1} failed:`, (e as Error).message?.slice(0, 300));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

/** Provider: the locally installed Claude Code CLI. */
async function runProvider(call: ModelCall<unknown>): Promise<string> {
  const images = call.images ?? [];
  const imageText = images.length
    ? `\n\nFirst use the Read tool to look at these image files, in this order:\n${images.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n`
    : '';
  const prompt = `${call.prompt}${imageText}\n\nRespond with a single JSON value only, no prose, no markdown fences.`;
  const args = ['-p', prompt, '--output-format', 'json', '--model', call.model ?? DEFAULT_MODEL, '--system-prompt', call.system];
  if (images.length) {
    args.push('--tools', 'Read', '--allowedTools', 'Read');
    for (const dir of new Set(images.map((p) => path.dirname(p)))) args.push('--add-dir', dir);
  } else {
    args.push('--tools', '');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out (${call.role})`));
    }, call.timeoutMs ?? 10 * 60_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  const envelope = JSON.parse(stdout);
  console.log(`[${call.role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 500)}`);
  return String(envelope.result ?? '');
}

/** Pull the first JSON object/array out of a model reply. */
export function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(t);
  } catch {
    const start = t.search(/[[{]/);
    const end = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (start >= 0 && end > start) return JSON.parse(t.slice(start, end + 1));
    throw new Error('reply contained no JSON');
  }
}
