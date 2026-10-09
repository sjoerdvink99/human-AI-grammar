import { spawn } from 'node:child_process';

/**
 * The single provider boundary for every model step in the design.
 * Swap this function to change provider (e.g. the Anthropic API or another vendor).
 *
 * Model roles from the design:
 *  - model_1: text LLM (decompose / assign / compose / generate / expand / select)
 *  - model_2: image generator  (emulated: Claude writes an SVG illustration)
 *  - model_3: saliency model   (emulated: Claude predicts a coarse saliency grid)
 */
export type ModelRole = 'model_1' | 'model_2' | 'model_3';

export interface ModelCall {
  role: ModelRole;
  system: string;
  prompt: string;
  /** JSON Schema of the structured output */
  schema: object;
  timeoutMs?: number;
}

const ROLE_MODEL: Record<ModelRole, string | undefined> = {
  model_1: process.env.MODEL_1,
  model_2: process.env.MODEL_2,
  model_3: process.env.MODEL_3,
};

export async function callModel<T>(call: ModelCall): Promise<T> {
  if (process.env.MOCK_MODEL === '1') throw new Error('MOCK_MODEL set: model calls disabled');
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.schema),
  ];
  const model = ROLE_MODEL[call.role];
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${call.role} timed out`)); }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(call.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`Unparseable CLI output: ${stdout.slice(0, 300)}`); }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 300)}`);
  let value = envelope.structured_output;
  if (value === undefined && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) value = JSON.parse(m[0]);
  }
  if (value === undefined) throw new Error('Model returned no structured output');
  console.log(`[${call.role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return value as T;
}
