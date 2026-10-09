// The single model-provider boundary. Every [model_N op] in the design goes
// through callModel(). Swap the body of runClaude() to change provider.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { z } from 'zod';

export type ModelConfig = {
  /** Design actor, e.g. "model_2". */
  actor: string;
  system: string;
  /** CLI model alias; undefined = CLI default (or CLAUDE_MODEL env). */
  model?: string;
};

export type ModelImage = { name: string; dataUrl: string };

export type ModelCall<T> = {
  config: ModelConfig;
  prompt: string;
  schema: z.ZodType<T>;
  images?: ModelImage[];
  timeoutMs?: number;
};

export type ModelResult<T> = { data: T; raw: string; ms: number; attempts: number };

export async function callModel<T>(call: ModelCall<T>): Promise<ModelResult<T>> {
  const started = Date.now();
  const dir = mkdtempSync(path.join(tmpdir(), 'systemx-'));
  try {
    const imageLines: string[] = [];
    for (const img of call.images ?? []) {
      const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/.exec(img.dataUrl);
      if (!m) throw new Error(`Image ${img.name} is not a base64 data URL`);
      const file = path.join(dir, `${img.name}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
      writeFileSync(file, Buffer.from(m[2], 'base64'));
      imageLines.push(`- ${img.name}: ${file}`);
    }
    let prompt = call.prompt;
    if (imageLines.length) {
      prompt =
        `Use the Read tool to view these image files before answering:\n${imageLines.join('\n')}\n\n` + prompt;
    }
    prompt += '\n\nRespond with a single JSON object only. No prose, no markdown fences.';

    let lastError = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      const p = attempt === 1 ? prompt : `${prompt}\n\nYour previous answer was invalid: ${lastError}\nFix it.`;
      const raw = await runClaude(call.config, p, dir, imageLines.length > 0, call.timeoutMs ?? 240_000);
      try {
        const json = extractJson(raw);
        const parsed = call.schema.safeParse(json);
        if (parsed.success) return { data: parsed.data, raw, ms: Date.now() - started, attempts: attempt };
        lastError = parsed.error.issues
          .slice(0, 5)
          .map((i) => `${i.path.join('.')}: ${i.message}`)
          .join('; ');
      } catch (e) {
        lastError = (e as Error).message;
      }
    }
    throw new Error(`${call.config.actor}: model output failed validation (${lastError})`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runClaude(cfg: ModelConfig, prompt: string, dir: string, needsRead: boolean, timeoutMs: number) {
  const args = [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--system-prompt',
    cfg.system,
    '--no-session-persistence',
    '--setting-sources',
    '',
    '--tools',
    needsRead ? 'Read' : '',
  ];
  if (needsRead) args.push('--allowedTools', 'Read', '--add-dir', dir);
  const model = cfg.model ?? process.env.CLAUDE_MODEL;
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${cfg.actor}: model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`${cfg.actor}: ${envelope.result ?? 'CLI error'}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`${cfg.actor}: CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
  });
}

/** Pull the first JSON object out of a model reply. */
export function extractJson(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in reply');
  return JSON.parse(body.slice(start, end + 1));
}
