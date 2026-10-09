import { spawn } from 'node:child_process';

/**
 * The single model-provider seam. Every model step goes through here.
 * Current provider: the local Claude Code CLI (`claude -p --output-format json`),
 * started with CLAUDECODE removed from the environment.
 * To swap providers, reimplement this function with the same signature.
 */
export interface ModelCall {
  system: string;
  prompt: string;
  /** Absolute path of an image the model must look at (read through the CLI's Read tool). */
  imagePath?: string;
  timeoutMs?: number;
}

export async function callModel({ system, prompt, imagePath, timeoutMs = 240_000 }: ModelCall): Promise<string> {
  const fullPrompt = [
    system,
    imagePath ? `First, use the Read tool to view the artwork image at this absolute path: ${imagePath}` : '',
    prompt,
  ]
    .filter(Boolean)
    .join('\n\n');

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const args = ['-p', fullPrompt, '--output-format', 'json'];
  if (imagePath) args.push('--allowedTools', 'Read');

  const bin = process.env.CLAUDE_BIN || 'claude';

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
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
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${err || out}`.slice(0, 2000)));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`Model error: ${envelope.result ?? 'unknown'}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 500)}`));
      }
    });
  });
}
