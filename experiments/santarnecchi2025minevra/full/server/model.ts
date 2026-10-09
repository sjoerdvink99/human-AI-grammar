// The single model-provider function. Every model step (model_1, model_2) calls callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel() only.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelCall {
  /** Distinct model role from the design (model_1, model_2) — used for logging/config. */
  role: 'model_1' | 'model_2';
  system: string;
  prompt: string;
  /** JSON schema for structured output. */
  jsonSchema: object;
  timeoutMs?: number;
}

export async function callModel(call: ModelCall): Promise<unknown> {
  const args = [
    '-p', call.prompt,
    '--output-format', 'json',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.jsonSchema),
  ];
  const model = process.env[`CLAUDE_MODEL_${call.role.toUpperCase()}`] ?? process.env.CLAUDE_MODEL;
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${call.role} timed out`));
    }, call.timeoutMs ?? 180_000);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output`);
  }
  if (envelope.is_error) throw new Error(`${call.role}: ${envelope.result ?? 'model error'}`);
  console.log(`[${call.role}] ${Date.now() - started} ms`);
  if (envelope.structured_output !== undefined) return envelope.structured_output;
  // Fallback: extract a JSON object from the text result.
  const text = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`${call.role}: no JSON in output`);
  return JSON.parse(m[0]);
}
