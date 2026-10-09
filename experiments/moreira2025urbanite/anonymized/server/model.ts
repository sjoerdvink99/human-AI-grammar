// The single model entry point. Swap the provider by changing this file only.
import { spawn } from 'node:child_process';
import { z } from 'zod';

const MODEL_TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

/** Raw text completion via the local Claude Code CLI (`claude -p --output-format json`). */
export async function callModelText(prompt: string, system?: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--disallowedTools', 'Bash,Edit,Write,Read,WebFetch,WebSearch,Glob,Grep,Task'];
  if (system) args.push('--append-system-prompt', system);
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, MODEL_TIMEOUT_MS);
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
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${err || out}`.slice(0, 800)));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Structured model call: output is parsed and validated against `schema`; one retry with the validation error. */
export async function callModel<T>(prompt: string, schema: z.ZodType<T>): Promise<T> {
  const system = 'You are a component of a data-analysis application. Respond with a single JSON value only, no prose, no markdown fences.';
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid: ${lastError}\nReturn corrected JSON only.`;
    const text = await callModelText(p, system);
    try {
      return schema.parse(extractJson(text));
    } catch (e) {
      lastError = e instanceof Error ? e.message.slice(0, 500) : String(e);
    }
  }
  throw new Error(`Model output failed validation: ${lastError}`);
}
