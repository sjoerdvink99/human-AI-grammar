// model_1 (large vision-language model) provider.
// Every model_1 call goes through callModel(); swap the implementation here to change provider.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Images are passed as absolute file
// paths that the model opens with its Read tool.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { parseJsonReply, ValidationError } from '../shared/validate';
import { DATA_DIR } from './paths';

export interface ModelRequest<T> {
  /** short name of the grammar operation, for logs, e.g. "model_1 generate suggestions" */
  op: string;
  system: string;
  prompt: string;
  /** absolute paths of PNG images the model must look at */
  images?: string[];
  /** parse + validate the JSON reply; throw ValidationError to trigger a retry */
  validate: (json: unknown) => T;
  retries?: number;
}

const MODEL = process.env.MODEL_1 || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240_000);
const WORK_DIR = path.join(DATA_DIR, 'model_cwd');
mkdirSync(WORK_DIR, { recursive: true });

function runClaude(system: string, prompt: string, useImages: boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', MODEL, '--system-prompt', system];
    if (useImages) args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', DATA_DIR);
    else args.push('--tools', '');
    const child = spawn('claude', args, { env, cwd: WORK_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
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
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result ?? 'unknown'}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export async function callModel<T>(req: ModelRequest<T>): Promise<T> {
  const retries = req.retries ?? 1;
  let prompt = req.prompt;
  if (req.images?.length) {
    prompt =
      `First use the Read tool to view these image file(s):\n${req.images.map((p) => `- ${p}`).join('\n')}\n\n` + prompt;
  }
  prompt += '\n\nReply with only the JSON object, no prose and no code fences.';
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const t0 = Date.now();
    try {
      const text = await runClaude(req.system, prompt, !!req.images?.length);
      const value = req.validate(parseJsonReply(text));
      console.log(`[${req.op}] ok in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return value;
    } catch (e) {
      lastErr = e;
      console.warn(`[${req.op}] attempt ${attempt + 1} failed: ${(e as Error).message}`);
      if (e instanceof ValidationError) {
        prompt += `\n\nYour previous reply was rejected: ${e.message}. Fix it and reply again with valid JSON only.`;
      }
    }
  }
  throw lastErr;
}
