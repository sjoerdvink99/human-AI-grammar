// The single model entry point. Swap the provider by replacing callModel's body.
import { spawn } from 'node:child_process';

export interface ModelOptions {
  timeoutMs?: number;
  model?: string;
}

/** Sends one prompt to the model and returns its text reply. */
export async function callModel(prompt: string, opts: ModelOptions = {}): Promise<string> {
  return callClaudeCli(prompt, opts);
}

function callClaudeCli(prompt: string, { timeoutMs = 240_000, model }: ModelOptions): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', ''];
  if (model ?? process.env.MODEL) args.push('--model', (model ?? process.env.MODEL)!);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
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
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 2000)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pulls the first JSON object out of a model reply (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('model reply contained no JSON object');
  return JSON.parse(candidate.slice(start, end + 1));
}
