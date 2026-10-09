import { spawn } from 'node:child_process';
import os from 'node:os';

/**
 * The single model-provider function. Every [model …] step goes through here, so swapping the
 * provider (e.g. to the Anthropic API) only means re-implementing this function.
 *
 * Current provider: the locally installed Claude Code CLI in print mode with JSON output and a
 * JSON schema for structured output. CLAUDECODE is removed from the environment so the CLI can be
 * started from inside another Claude Code session.
 */
export interface ModelCall {
  system: string;
  prompt: string;
  /** JSON schema the output must satisfy */
  schema: object;
  timeoutMs?: number;
}

export async function callModel<T>({ system, prompt, schema, timeoutMs = 120_000 }: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    prompt,
    '--output-format',
    'json',
    '--system-prompt',
    system,
    '--json-schema',
    JSON.stringify(schema),
    '--tools',
    '',
    '--no-session-persistence',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      env,
      cwd: os.tmpdir(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited with ${code}: ${err || out}`.slice(0, 500)));
      else resolve(out);
    });
  });

  const envelope = JSON.parse(stdout);
  if (envelope.is_error) throw new Error(`model error: ${envelope.result ?? envelope.subtype}`);
  if (envelope.structured_output) return envelope.structured_output as T;
  // fall back to parsing the text result
  const text: string = envelope.result ?? '';
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('model returned no JSON');
  return JSON.parse(match[0]) as T;
}
