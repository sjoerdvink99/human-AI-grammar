// Provider-swappable model call. The design (design.json) contains no `model` actor — every step
// is a human or a deterministic tool — so no process calls this function. It is kept as the single
// place where a model provider would be plugged in (currently: the local Claude Code CLI).
import { spawn } from 'node:child_process';

export interface ModelResult { text: string; raw: unknown }

export async function callModel(prompt: string, opts: { system?: string; timeoutMs?: number } = {}): Promise<ModelResult> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', prompt, '--output-format', 'json'];
  if (opts.system) args.push('--append-system-prompt', opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('model call timed out')); }, opts.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err}`));
      try {
        const raw = JSON.parse(out);
        resolve({ text: String(raw.result ?? ''), raw });
      } catch (e) {
        reject(new Error(`could not parse claude output: ${(e as Error).message}`));
      }
    });
  });
}
