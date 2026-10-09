// The single model-provider function. Every model step in the design goes through callModel().
// Swap the body of this function to use a different provider (e.g. an HTTP API).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ModelCall {
  /** model role from the design, e.g. "model_1" — used for logging and configuration */
  role: string;
  system: string;
  user: string;
  timeoutMs?: number;
}

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const WORKDIR = join(tmpdir(), 'system-x-model');
mkdirSync(WORKDIR, { recursive: true });

export async function callModel({ role, system, user, timeoutMs = 240_000 }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE; // the CLI refuses / behaves differently when nested inside another Claude Code session
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
    '--setting-sources', '',
  ];
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: WORKDIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${role}: model call timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`${role}: could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      console.log(`[model] ${role} finished in ${((Date.now() - started) / 1000).toFixed(1)}s (exit ${code})`);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${role}: ${parsed.result || 'model error'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${role}: unexpected CLI output (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.write(user);
    child.stdin.end();
  });
}
