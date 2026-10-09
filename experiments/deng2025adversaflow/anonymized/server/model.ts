import { spawn } from 'node:child_process';

/**
 * The single provider function every model step goes through.
 * Swap the body to change provider (e.g. an HTTP API); callers only rely on the signature.
 *
 * Current provider: the locally installed Claude Code CLI in print mode with structured output.
 */
export interface ModelCall {
  role: 'model_1' | 'model_2' | 'model_3' | 'model_4';
  model: string; // CLI alias, e.g. 'sonnet' | 'haiku'
  system: string;
  prompt: string;
  schema: object; // JSON Schema for the structured output
  timeoutMs?: number;
}

export async function callModel<T = unknown>(call: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format',
    'json',
    '--model',
    call.model,
    '--tools',
    '',
    '--system-prompt',
    call.system,
    '--json-schema',
    JSON.stringify(call.schema),
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${call.role}: model call timed out`));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.write(call.prompt);
    child.stdin.end();
  });
  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`${call.role}: ${envelope.result ?? 'model error'}`);
  let data = envelope.structured_output;
  if (data === undefined && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) data = JSON.parse(m[0]);
  }
  if (data === undefined) throw new Error(`${call.role}: no structured output`);
  console.log(`[${call.role}/${call.model}] ${Date.now() - started} ms`);
  return data as T;
}
