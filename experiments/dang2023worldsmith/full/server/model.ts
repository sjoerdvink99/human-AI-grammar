// The single provider swap point. Every model step in the app goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// spawned with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';

export interface ModelRequest {
  system: string;
  prompt: string;
  /** model role label, for logs only */
  role: string;
}

const MODEL = process.env.HAI_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.HAI_TIMEOUT_MS || 240_000);

export async function callModel(req: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', req.system,
  ];
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      console.log(`[model:${req.role}] exit=${code} ${((Date.now() - started) / 1000).toFixed(1)}s`);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`could not parse CLI output (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.write(req.prompt);
    child.stdin.end();
  });
}
