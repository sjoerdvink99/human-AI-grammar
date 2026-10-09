// The single model-provider function. Swap the body of callModel() to change providers.
import { spawn } from 'node:child_process';

export interface ModelCall {
  system: string;
  prompt: string;
  /** Model alias or id; defaults to CLAUDE_MODEL or 'haiku'. */
  model?: string;
  timeoutMs?: number;
}

/** Calls the locally installed Claude Code CLI in print mode and returns the text result. */
export function callModel({ system, prompt, model, timeoutMs = 120_000 }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format',
    'json',
    '--model',
    model ?? process.env.CLAUDE_MODEL ?? 'haiku',
    '--system-prompt',
    system,
    '--tools',
    '',
    '--no-session-persistence',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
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
        if (parsed.is_error || parsed.subtype === 'error') return reject(new Error(String(parsed.result ?? 'model error')));
        if (typeof parsed.result !== 'string') return reject(new Error('No result in CLI output'));
        resolve(parsed.result);
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}
