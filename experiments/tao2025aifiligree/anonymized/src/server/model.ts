// The single model-provider boundary. Every model step calls callModel().
// Current provider: the locally installed Claude Code CLI. Swap this function to change providers.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ModelCall {
  /** distinguishes model roles (one prompt/config per operation) */
  role: 'generate-candidate' | 'generate-from-reference' | 'modify-region';
  system: string;
  prompt: string;
  /** JSON schema for the structured output */
  schema: object;
  timeoutMs?: number;
}

// Neutral working directory so the CLI does not pick up this project's files.
const WORKDIR = mkdtempSync(join(tmpdir(), 'systemx-model-'));

export async function callModel<T>(call: ModelCall): Promise<T> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.schema),
  ];
  if (process.env.SYSTEMX_MODEL) args.push('--model', process.env.SYSTEMX_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { cwd: WORKDIR, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call (${call.role}) timed out`));
    }, call.timeoutMs ?? 240_000);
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
    child.stdin.end(call.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`model returned non-JSON envelope: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output) return envelope.structured_output as T;
  // Fallback: parse the text result as JSON.
  try {
    return JSON.parse(String(envelope.result)) as T;
  } catch {
    throw new Error('model output was not valid JSON');
  }
}
