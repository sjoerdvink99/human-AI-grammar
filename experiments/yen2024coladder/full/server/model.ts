// The single provider boundary for every [model …] step in the design.
// Swap the body of callModel() to change provider (e.g. the Anthropic SDK).
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCall {
  /** System prompt: the role of this model operation. */
  system: string;
  /** User prompt built only from the representations of the preceding state. */
  prompt: string;
  /** Model alias for the CLI; undefined = CLI default. */
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export class ModelError extends Error {}

export function callModel({ system, prompt, model, timeoutMs = 180_000, signal }: ModelCall): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p',
      '--output-format', 'json',
      '--tools', '',
      '--no-session-persistence',
      '--system-prompt', system,
    ];
    if (model) args.push('--model', model);

    // Run outside the project so no CLAUDE.md or project settings leak into the context.
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir() });
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const onAbort = () => {
      child.kill('SIGTERM');
      finish(() => reject(new ModelError('aborted')));
    };
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      finish(() => reject(new ModelError(`model call timed out after ${timeoutMs} ms`)));
    }, timeoutMs);
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener('abort', onAbort);
    }

    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => finish(() => reject(new ModelError(`could not start claude CLI: ${err.message}`))));
    child.on('close', (code) => {
      finish(() => {
        try {
          const parsed = JSON.parse(stdout);
          if (parsed.is_error) return reject(new ModelError(`model error: ${parsed.result ?? parsed.subtype}`));
          if (typeof parsed.result !== 'string') return reject(new ModelError('model returned no text result'));
          resolve(parsed.result);
        } catch {
          reject(new ModelError(`claude CLI exited with ${code}: ${(stderr || stdout).slice(0, 500)}`));
        }
      });
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from a model reply (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new ModelError('model reply contained no JSON object');
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch (e) {
    throw new ModelError(`model reply was not valid JSON: ${(e as Error).message}`);
  }
}

/** Call the model and validate its JSON reply; retries once when validation fails. */
export async function callModelJson<T>(call: ModelCall, validate: (raw: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel(
      attempt === 0
        ? call
        : { ...call, prompt: `${call.prompt}\n\nYour previous reply was invalid (${(lastErr as Error).message}). Reply again with only the JSON object in the required shape.` },
    );
    try {
      return validate(extractJson(text));
    } catch (e) {
      if (call.signal?.aborted) throw e;
      lastErr = e;
    }
  }
  throw lastErr;
}
