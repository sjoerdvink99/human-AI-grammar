// The single provider function. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI in print mode with structured output.
// To swap providers, reimplement this function with the same signature.

import { spawn } from 'node:child_process';

export interface ModelConfig {
  /** model alias passed to the provider */
  model: string;
  /** JSON schema for structured output */
  schema: object;
  timeoutMs?: number;
}

export async function callModel<T>(prompt: string, cfg: ModelConfig): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', cfg.model,
    '--tools', '',
    '--no-session-persistence',
    '--json-schema', JSON.stringify(cfg.schema),
  ];
  return new Promise<T>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, cfg.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const res = JSON.parse(out);
        if (res.is_error) return reject(new Error(`model error: ${res.result ?? res.subtype}`));
        if (res.structured_output !== undefined) return resolve(res.structured_output as T);
        const txt: string = res.result ?? '';
        return resolve(JSON.parse(txt.slice(txt.indexOf('{'), txt.lastIndexOf('}') + 1)) as T);
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
