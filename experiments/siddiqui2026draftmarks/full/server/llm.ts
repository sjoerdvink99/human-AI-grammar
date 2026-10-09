// The single model-provider function. Every model step (model_1, model_2) goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelCall {
  /** model role from the design, used for logging only */
  role: 'model_1' | 'model_2';
  system: string;
  user: string;
  timeoutMs?: number;
}

export async function callModel({ role, system, user, timeoutMs = 120_000 }: ModelCall): Promise<string> {
  if (process.env.MOCK_MODEL === '1') return mockModel(role, user);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    // run in a temp dir so no project CLAUDE.md is picked up
    const child = spawn('claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${role}: model call timed out`));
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
        if (parsed.is_error || typeof parsed.result !== 'string') {
          return reject(new Error(`${role}: ${parsed.result ?? 'model error'}`));
        }
        console.log(`[${role}] ${Date.now() - started}ms`);
        resolve(parsed.result.trim());
      } catch {
        reject(new Error(`${role}: claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.write(user);
    child.stdin.end();
  });
}

/** Deterministic stand-in used by tests (MOCK_MODEL=1). */
function mockModel(role: string, user: string): string {
  if (role === 'model_2') {
    const ids = [...user.matchAll(/"id":\s*"([^"]+)"/g)].map((m) => m[1]);
    return JSON.stringify(ids.map((id) => ({ id, label: 'generation' })));
  }
  return 'This is a mock AI suggestion produced for testing.';
}
