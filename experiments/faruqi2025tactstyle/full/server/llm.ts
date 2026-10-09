// The single model-provider function. Swap the body of `callModel` to change provider.
// Current provider: the locally installed Claude Code CLI in print mode.

import { spawn } from 'node:child_process';

export interface ModelCall {
  prompt: string;
  /** Directory the model may read images from (via its Read tool). */
  imageDir?: string;
  timeoutMs?: number;
}

export interface ModelResult {
  text: string;
  costUsd?: number;
  durationMs: number;
}

export async function callModel({ prompt, imageDir, timeoutMs = 240_000 }: ModelCall): Promise<ModelResult> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', prompt, '--output-format', 'json'];
  if (imageDir) args.push('--allowedTools', 'Read', '--add-dir', imageDir);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    // stdin must be closed, otherwise the CLI waits for input before exiting.
    const child = spawn('claude', args, { env, cwd: imageDir ?? process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`model error: ${env.result ?? env.subtype}`));
        resolve({ text: String(env.result ?? ''), costUsd: env.total_cost_usd, durationMs: Date.now() - started });
      } catch {
        reject(new Error(`claude CLI exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
  });
}

/** Extract the first JSON object from model text (handles code fences and prose). */
export function extractJson(text: string): any {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('model output contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}
