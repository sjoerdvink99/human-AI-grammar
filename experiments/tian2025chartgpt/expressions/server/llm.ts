// The single model-provider function. Every model step (model_1, model_2) goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`), started with
// CLAUDECODE removed from the environment. Swap this function to change providers.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelRole {
  /** CLI model alias or id */
  model: string;
  /** system prompt for this role */
  system: string;
}

export const MODEL_1: ModelRole = {
  model: process.env.MODEL_1 ?? 'haiku',
  system:
    'You are model_1, a step-by-step chart generator. You answer one sub-task of turning a natural-language request about a data table into a chart. ' +
    'You only output JSON matching the requested schema. You never use tools.',
};

export const MODEL_2: ModelRole = {
  model: process.env.MODEL_2 ?? 'sonnet',
  system:
    'You are model_2, a dataset writer. You rewrite precise chart requests into more abstract, natural requests that a real analyst would type, ' +
    'while keeping them answerable by the same chart. You only output JSON. You never use tools.',
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

/** Calls the model and returns its raw text answer. */
export async function callModel(role: ModelRole, prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--model', role.model, '--append-system-prompt', role.system, '--tools', ''];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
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
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extracts the first JSON value from a model answer (tolerates code fences and prose). */
export function parseJson<T = any>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model answer');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Calls the model, parses JSON and validates it; retries once with the validation error appended. */
export async function callModelJson<T>(role: ModelRole, prompt: string, validate: (x: any) => T): Promise<T> {
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid: ${lastErr}\nAnswer again with valid JSON only.`;
    const text = await callModel(role, p);
    try {
      return validate(parseJson(text));
    } catch (e) {
      lastErr = (e as Error).message;
    }
  }
  throw new Error(`model output invalid: ${lastErr}`);
}
