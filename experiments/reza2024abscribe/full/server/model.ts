// The single provider function. Every model step in the app goes through callModel().
// Swap the provider by replacing the body of this function.
import { spawn } from 'node:child_process';

export interface ModelRequest {
  system: string;
  prompt: string;
  /** JSON Schema for the structured output */
  schema: object;
  timeoutMs?: number;
}

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
  ];
  if (process.env.MODEL) args.push('--model', process.env.MODEL);

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, req.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error('Could not parse model CLI output');
  }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output && typeof envelope.structured_output === 'object') {
    return envelope.structured_output as T;
  }
  // Fallback: the result text itself may be JSON.
  try {
    return JSON.parse(envelope.result ?? '') as T;
  } catch {
    throw new Error('Model did not return structured output');
  }
}
