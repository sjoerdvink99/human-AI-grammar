import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelRequest {
  system: string;
  prompt: string;
  /** JSON Schema for structured output */
  schema: object;
  timeoutMs?: number;
}

/**
 * The single provider boundary. Every model step goes through here.
 * Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
 * started with CLAUDECODE removed from the environment. Swap this function to change provider.
 */
export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format',
    'json',
    '--tools',
    '',
    '--system-prompt',
    req.system,
    '--json-schema',
    JSON.stringify(req.schema),
  ];
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: tmpdir() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, req.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => (clearTimeout(timer), reject(e)));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });
  const envelope = JSON.parse(stdout);
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result ?? 'unknown'}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  const text = String(envelope.result ?? '').replace(/^```(?:json)?\s*|\s*```$/g, '');
  return JSON.parse(text) as T;
}
