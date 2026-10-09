// The single model-provider function. Every text model step (model_2 extract, model_3 generate)
// goes through callModel(). To swap provider (e.g. Anthropic API, OpenAI, local), rewrite this file only.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelCall {
  /** design actor, e.g. "model_2 extract" — used for logging and model choice */
  role: string;
  system: string;
  prompt: string;
  /** JSON schema for structured output */
  schema: object;
  /** model alias; defaults by role */
  model?: string;
  timeoutMs?: number;
}

const EXTRACT_MODEL = process.env.EXTRACT_MODEL || 'haiku';
const GENERATE_MODEL = process.env.GENERATE_MODEL || 'sonnet';

export async function callModel<T = unknown>(call: ModelCall): Promise<T> {
  const model = call.model || (call.role.startsWith('model_2') ? EXTRACT_MODEL : GENERATE_MODEL);
  const args = [
    '-p', call.prompt,
    '--output-format', 'json',
    '--model', model,
    '--tools', '',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE; // allow running the CLI from inside a Claude Code session

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${call.role}: model call timed out`));
    }, call.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope: any;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output`);
  }
  if (envelope.is_error) throw new Error(`${call.role}: ${envelope.result || envelope.subtype}`);
  console.log(`[${call.role}] ${model} ${Date.now() - started}ms`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  // fallback: pull JSON from the text result
  const text: string = envelope.result ?? '';
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`${call.role}: no JSON in model output`);
  return JSON.parse(match[0]) as T;
}
