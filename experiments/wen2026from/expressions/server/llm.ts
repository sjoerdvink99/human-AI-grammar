// The single model-provider function. Every model step (model_1 … model_6) goes through
// callModel(). To swap providers (e.g. the Anthropic API), reimplement this function only.
import { spawn } from 'node:child_process';
import { z } from 'zod';

export interface ModelCall<T extends z.ZodType> {
  /** Design role, e.g. "model_1"; used for logging and per-role configuration. */
  role: string;
  system: string;
  prompt: string;
  schema: T;
  /** CLI model alias. Defaults per role from env MODEL_<ROLE> or MODEL_DEFAULT, else "sonnet". */
  model?: string;
  timeoutMs?: number;
  /**
   * For long free-form outputs (e.g. SVG markup): request plain text instead of structured JSON
   * and validate `{ [textField]: text }` against the schema. Much faster for large outputs.
   */
  textField?: string;
}

export class ModelError extends Error {}

function modelFor(role: string, explicit?: string): string {
  return (
    process.env[`MODEL_${role.toUpperCase()}`] ?? explicit ?? process.env.MODEL_DEFAULT ?? 'sonnet'
  );
}

function runClaude(args: string[], input: string, timeoutMs: number): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE; // the CLI refuses to start nested inside a Claude Code session otherwise
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: process.env.CLAUDE_CWD ?? '/tmp',
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError(`could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(input);
  });
}

/** Call the model with a typed output schema; validates and retries once on invalid output. */
export async function callModel<T extends z.ZodType>(call: ModelCall<T>): Promise<z.infer<T>> {
  const { $schema: _drop, ...jsonSchema } = z.toJSONSchema(call.schema, { target: 'draft-7' }) as Record<string, unknown>;
  void _drop;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', modelFor(call.role, call.model),
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', call.system,
    ...(call.textField ? [] : ['--json-schema', JSON.stringify(jsonSchema)]),
  ];
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      attempt === 0
        ? call.prompt
        : `${call.prompt}\n\nYour previous answer was invalid (${lastError}). Answer again, following the schema exactly.`;
    const started = Date.now();
    let raw: string;
    try {
      raw = await runClaude(args, prompt, call.timeoutMs ?? 240_000);
    } catch (e) {
      lastError = (e as Error).message;
      if (attempt === 0 && !/timed out/.test(lastError)) continue;
      throw e;
    }
    let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
    try {
      envelope = JSON.parse(raw);
    } catch {
      lastError = 'CLI did not return JSON';
      continue;
    }
    if (envelope.is_error) {
      console.log(`[${call.role}] model error: ${String(envelope.result).slice(0, 200)}`);
      lastError = String(envelope.result ?? 'model error').slice(0, 300);
      continue;
    }
    let candidate = envelope.structured_output;
    if (call.textField) candidate = { [call.textField]: String(envelope.result ?? '') };
    else if (candidate === undefined && typeof envelope.result === 'string') {
      try {
        candidate = JSON.parse(envelope.result.replace(/^```(?:json)?\s*|\s*```$/g, ''));
      } catch {
        /* fall through to validation error */
      }
    }
    const parsed = call.schema.safeParse(candidate);
    console.log(`[${call.role}] ${parsed.success ? 'ok' : 'invalid'} in ${Date.now() - started} ms`);
    if (parsed.success) return parsed.data;
    lastError = parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    console.log(`[${call.role}] validation failed: ${lastError}`);
  }
  throw new ModelError(`[${call.role}] invalid output after retry: ${lastError}`);
}
