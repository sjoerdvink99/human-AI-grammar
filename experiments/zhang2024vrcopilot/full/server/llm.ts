// The single model-provider function. Swap this file to change provider.
// Implementation: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { z } from 'zod';

export interface ModelCall<T> {
  /** Which model role this call implements (for logging), e.g. "model_2 extract". */
  role: string;
  system: string;
  prompt: string;
  schema: z.ZodType<T>;
  model?: string;
  timeoutMs?: number;
}

export class ModelError extends Error {}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const jsonSchema = z.toJSONSchema(call.schema, { target: 'draft-7' });
  const args = [
    '-p', call.prompt,
    '--output-format', 'json',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(jsonSchema),
    '--tools', '',
    '--no-session-persistence',
  ];
  if (call.model) args.push('--model', call.model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new ModelError(`${call.role}: timed out`)); }, call.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new ModelError(`${call.role}: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try { envelope = JSON.parse(stdout); } catch { throw new ModelError(`${call.role}: unparseable CLI output`); }
  if (envelope.is_error) throw new ModelError(`${call.role}: ${envelope.result ?? 'model error'}`);

  let raw: unknown = envelope.structured_output;
  if (raw === undefined && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) { try { raw = JSON.parse(m[0]); } catch { /* fall through */ } }
  }
  const parsed = call.schema.safeParse(raw);
  if (!parsed.success) throw new ModelError(`${call.role}: invalid output: ${parsed.error.message.slice(0, 400)}`);
  console.log(`[${call.role}] ${Date.now() - started} ms`);
  return parsed.data;
}
