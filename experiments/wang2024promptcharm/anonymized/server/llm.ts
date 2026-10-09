// The single provider boundary. Every model step in the design (model_1, model_2, model_3)
// goes through callModel(). Swap the body of this function to use another provider.
import { spawn } from 'node:child_process';
import { z } from 'zod';

export type ModelRole = 'model_1' | 'model_2' | 'model_3';

export interface ModelCall {
  role: ModelRole;
  system: string;
  user: string;
  timeoutMs?: number;
}

/** Per-role model override, e.g. MODEL_2=sonnet. Falls back to CLAUDE_MODEL, then the CLI default. */
function modelFor(role: ModelRole): string | undefined {
  return process.env[role.toUpperCase()] || process.env.CLAUDE_MODEL || undefined;
}

export async function callModel({ role, system, user, timeoutMs = 240_000 }: ModelCall): Promise<string> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  const model = modelFor(role);
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${role} timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${role}: ${parsed.result ?? 'model error'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${role} failed (exit ${code}): ${err.slice(0, 500) || out.slice(0, 500)}`));
      }
    });
    child.stdin.end(user);
  });
}

/** Pull the first JSON object out of a model reply (tolerates ``` fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}

/** Call a model and validate its JSON reply against a schema; one retry with the error fed back. */
export async function callModelJson<T>(call: ModelCall, schema: z.ZodType<T>, check?: (v: T) => string | null): Promise<T> {
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const user = attempt === 0 ? call.user : `${call.user}\n\nYour previous reply was invalid: ${lastError}. Reply again with valid JSON only.`;
    try {
      const text = await callModel({ ...call, user });
      const value = schema.parse(extractJson(text));
      const problem = check?.(value) ?? null;
      if (!problem) return value;
      lastError = problem;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
      if (/timed out|ENOENT/.test(lastError)) break;
    }
  }
  throw new Error(`${call.role} returned invalid output: ${lastError}`);
}
