/**
 * The single model-provider function. Every `[model …]` step in the design goes through
 * `callModel`. To swap providers (e.g. the Anthropic API), replace the body of this function.
 *
 * Current provider: the locally installed Claude Code CLI, run as
 *   claude -p --output-format json [--model <m>]
 * with the CLAUDECODE environment variable removed and the prompt passed on stdin.
 */
import { spawn } from 'node:child_process';

export interface ModelOptions {
  /** Role tier: 'fast' for latency-sensitive steps (autocomplete), 'default' otherwise. */
  tier?: 'fast' | 'default';
  timeoutMs?: number;
}

const MODEL_DEFAULT = process.env.SKETCH_MODEL || ''; // '' → CLI default model
const MODEL_FAST = process.env.SKETCH_MODEL_FAST || 'haiku';
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';

export async function callModel(prompt: string, opts: ModelOptions = {}): Promise<string> {
  const model = opts.tier === 'fast' ? MODEL_FAST : MODEL_DEFAULT;
  const args = ['-p', '--output-format', 'json'];
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, opts.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start Claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error || typeof parsed.result !== 'string') {
          reject(new Error(`Model error: ${parsed.result ?? parsed.subtype ?? 'unknown'}`));
        } else {
          resolve(parsed.result);
        }
      } catch {
        reject(new Error(`Claude CLI exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}
