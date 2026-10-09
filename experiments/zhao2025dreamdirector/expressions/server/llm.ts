/**
 * The single model gateway. Every model step in the design goes through `callModel`.
 * Swap the provider by replacing the body of `runProvider`.
 *
 * Current provider: the locally installed Claude Code CLI, run as
 *   claude -p --output-format json --tools "" --system-prompt <role prompt> [--json-schema <schema>]
 * with the CLAUDECODE environment variable removed.
 */
import { spawn } from 'node:child_process';
import { z } from 'zod';

/** Distinct model roles from the design: model_1 (text) and model_2 (illustration). */
export type ModelRole = 'model_1' | 'model_2';

const ROLE_SYSTEM: Record<ModelRole, string> = {
  model_1:
    'You are model_1, a careful writing assistant inside a guided nightmare-rescripting tool used by a dreamer together with a guide (therapist or caregiver). ' +
    'Write gently and concretely. Never add new frightening or graphic content. Never give medical advice. ' +
    'Answer only with the requested structured data.',
  model_2:
    'You are model_2, an illustrator that draws with SVG. You produce one self-contained SVG illustration per request: ' +
    'viewBox="0 0 512 512", no external resources, no <script>, no <foreignObject>, no event handlers, no text elements. ' +
    'Use soft, dream-like shapes, gradients and a calm palette. Keep the SVG under about 9000 characters. ' +
    'Answer only with the requested structured data.',
};

const MODEL_FOR_ROLE: Record<ModelRole, string | undefined> = {
  model_1: process.env.MODEL_1 || undefined,
  model_2: process.env.MODEL_2 || undefined,
};

export interface ModelCall<T> {
  role: ModelRole;
  /** The user prompt, built only from the representations in the preceding state. */
  prompt: string;
  /** Output schema; the result is validated against it. */
  schema: z.ZodType<T>;
  timeoutMs?: number;
}

export class ModelError extends Error {}

export async function callModel<T>({ role, prompt, schema, timeoutMs = 240_000 }: ModelCall<T>): Promise<T> {
  const { $schema: _drop, ...jsonSchema } = z.toJSONSchema(schema, { unrepresentable: 'any' }) as Record<string, unknown>;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runProvider(role, prompt, jsonSchema, timeoutMs);
      const parsed = schema.safeParse(raw);
      if (parsed.success) return parsed.data;
      lastErr = new ModelError('Model output failed validation: ' + parsed.error.message);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new ModelError(String(lastErr));
}

async function runProvider(role: ModelRole, prompt: string, jsonSchema: unknown, timeoutMs: number): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', ROLE_SYSTEM[role],
    '--json-schema', JSON.stringify(jsonSchema),
  ];
  const model = MODEL_FOR_ROLE[role];
  if (model) args.push('--model', model);

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new ModelError(`Model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError('Could not start claude CLI: ' + e.message));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ModelError('claude CLI returned non-JSON output: ' + stdout.slice(0, 300));
  }
  if (envelope.is_error) throw new ModelError('Model error: ' + (envelope.result ?? 'unknown'));
  if (envelope.structured_output !== undefined) return envelope.structured_output;
  // Fallback: parse JSON out of the text result.
  const text = envelope.result ?? '';
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new ModelError('No JSON in model result');
  return JSON.parse(match[0]);
}
