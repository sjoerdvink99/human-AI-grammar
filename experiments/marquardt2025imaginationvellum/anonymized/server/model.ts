// The single model-provider function. Swap the body to change provider.
import { spawn } from 'node:child_process';

/** Model roles from the design: model_1 (images), model_2 (prompt expansion), model_3 (captioning). */
export type ModelRole = 'model_1' | 'model_2' | 'model_3';

const MODEL_FOR_ROLE: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet',
  model_2: process.env.MODEL_2 ?? 'haiku',
  model_3: process.env.MODEL_3 ?? 'haiku',
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);

export async function callModel(role: ModelRole, system: string, prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL_FOR_ROLE[role],
    '--tools', '',
    '--append-system-prompt', system,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${role} timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${role}: ${parsed.result ?? 'model error'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${role} failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
