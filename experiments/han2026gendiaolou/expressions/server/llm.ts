import { spawn } from 'node:child_process';
import type { z } from 'zod';

/**
 * The single model-provider boundary. Every [model op] in the design calls callModel().
 * Swap the body of `runProvider` to use another provider (e.g. the Anthropic API).
 */
export type ModelRole = 'model_1' | 'model_2';

const MODEL_FOR_ROLE: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet',
  model_2: process.env.MODEL_2 ?? 'sonnet',
};

export interface ModelCall<T> {
  role: ModelRole;
  system: string;
  user: string;
  /** zod schema for validation; jsonSchema for the provider's structured output */
  schema: z.ZodType<T>;
  jsonSchema: object;
  timeoutMs?: number;
}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runProvider(call);
      const parsed = call.schema.safeParse(raw);
      if (parsed.success) return parsed.data;
      lastErr = new Error('Model output failed validation: ' + parsed.error.message);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/** Claude Code CLI provider: `claude -p --output-format json` with CLAUDECODE removed. */
async function runProvider(call: ModelCall<unknown>): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL_FOR_ROLE[call.role],
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.jsonSchema),
  ];
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(call.user);
  });
  const envelope = JSON.parse(stdout);
  if (envelope.is_error) throw new Error('Model error: ' + String(envelope.result).slice(0, 500));
  if (envelope.structured_output !== undefined) return envelope.structured_output;
  return extractJson(String(envelope.result ?? ''));
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('No JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}
