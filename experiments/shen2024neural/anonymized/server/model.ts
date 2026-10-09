// The single provider boundary. Every model step in the design goes through callModel().
// Implementation: the locally installed Claude Code CLI in print mode with JSON output.
// To swap provider, replace the body of callModel (e.g. with an HTTP API client).
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  /** System prompt that configures the model role (model_1 … model_9). */
  system: string;
  /** User prompt built only from the representations in the preceding state. */
  prompt: string;
}

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);

export async function callModel(req: ModelRequest): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', req.system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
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
          reject(new Error(`model error: ${parsed.result ?? parsed.subtype ?? 'unknown'}`));
        } else resolve(parsed.result);
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(req.prompt);
  });
}
