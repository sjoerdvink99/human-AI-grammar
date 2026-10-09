// The single provider boundary: every model step calls callModel().
// Currently backed by the locally installed Claude Code CLI (`claude -p`).
import { spawn } from 'node:child_process';

export interface ModelCall {
  /** Role-specific system prompt (model_1 and model_2 each have their own). */
  system: string;
  /** User prompt, built only from the representations in the preceding state. */
  prompt: string;
  /** JSON Schema for structured output. */
  schema: object;
  /** Optional model override; defaults to $MODEL or "sonnet". */
  model?: string;
  timeoutMs?: number;
}

export class ModelError extends Error {}

export async function callModel<T = unknown>(call: ModelCall): Promise<T> {
  const model = call.model ?? process.env.MODEL ?? 'sonnet';
  const args = [
    '-p',
    call.prompt,
    '--output-format',
    'json',
    '--model',
    model,
    '--tools',
    '',
    '--system-prompt',
    call.system,
    '--json-schema',
    JSON.stringify(call.schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError('Model call timed out'));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError(`Could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ModelError('Unparseable CLI output');
  }
  if (envelope.is_error) throw new ModelError(`Model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  // Fallback: parse JSON out of the text result.
  const text = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new ModelError('Model returned no JSON');
  return JSON.parse(m[0]) as T;
}
