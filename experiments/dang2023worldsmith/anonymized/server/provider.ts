// The single model-provider function. Swap this file to change provider.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';

export interface ModelCall {
  system: string;
  prompt: string;
  /** Absolute paths of image files the model must look at (read via the CLI's Read tool). */
  imageFiles?: string[];
  /** Directory containing imageFiles; granted to the CLI with --add-dir. */
  imageDir?: string;
  timeoutMs?: number;
}

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const CLI = process.env.CLAUDE_BIN || 'claude';

export async function callModel(call: ModelCall): Promise<string> {
  const hasImages = !!call.imageFiles?.length;
  const args = [
    '-p',
    call.prompt,
    '--output-format',
    'json',
    '--model',
    MODEL,
    '--system-prompt',
    call.system,
    '--no-session-persistence',
    '--tools',
    hasImages ? 'Read' : '',
  ];
  if (hasImages) {
    args.push('--allowedTools', 'Read');
    if (call.imageDir) args.push('--add-dir', call.imageDir);
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(CLI, args, { env, stdio: ['ignore', 'pipe', 'pipe'], cwd: call.imageDir });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, call.timeoutMs ?? 240_000);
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
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited with ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      }
    });
  });
}
