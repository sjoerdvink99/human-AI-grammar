// The single model entry point. Every [model …] step goes through callModel(), so the provider can be swapped
// (e.g. for an image-generation API) without touching the operations.
import { spawn } from 'node:child_process';

export interface ModelCall {
  system: string;
  prompt: string;
  timeoutMs?: number;
}

const MODEL = process.env.MODEL ?? 'sonnet';
const CLAUDE_BIN = process.env.CLAUDE_BIN ?? 'claude';

export async function callModel({ system, prompt, timeoutMs = 300_000 }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE; // allow nested CLI use
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'], cwd: process.env.TMPDIR ?? '/tmp' });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${timeoutMs / 1000}s`));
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
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? parsed.subtype}`));
        if (typeof parsed.result !== 'string') return reject(new Error('Model returned no text result'));
        resolve(parsed.result);
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
