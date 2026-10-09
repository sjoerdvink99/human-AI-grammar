// The single model-provider function. Swap this implementation to change provider.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';

export interface ModelCall {
  system: string;
  prompt: string;
  /** JSON schema for structured output */
  schema: object;
  model?: string;
  timeoutMs?: number;
}

export async function callModel<T = unknown>({ system, prompt, schema, model, timeoutMs = 120_000 }: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', model ?? process.env.LLM_MODEL ?? 'haiku',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
  ];
  const bin = process.env.CLAUDE_BIN ?? 'claude';
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(bin, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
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
    child.stdin.end(prompt);
  });
  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  const text = envelope.result ?? '';
  const m = /\{[\s\S]*\}/.exec(text);
  if (!m) throw new Error(`Model returned no JSON: ${text.slice(0, 300)}`);
  return JSON.parse(m[0]) as T;
}
