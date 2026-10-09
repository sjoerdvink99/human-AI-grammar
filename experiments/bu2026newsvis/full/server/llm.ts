// model_1 (large language model) provider. Every model_1 step goes through callLLM / callLLMJson,
// so the provider can be swapped by replacing this one file.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface LLMOptions {
  system?: string;
  timeoutMs?: number;
}

/** Calls the locally installed Claude Code CLI (`claude -p --output-format json`) and returns the text result. */
export async function callLLM(prompt: string, opts: LLMOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', ''];
  if (opts.system) args.push('--system-prompt', opts.system);
  if (process.env.LLM_MODEL) args.push('--model', process.env.LLM_MODEL);
  const bin = process.env.CLAUDE_BIN || 'claude';

  return new Promise((resolve, reject) => {
    // Run from the OS temp dir so no project CLAUDE.md is loaded into the context.
    const child = spawn(bin, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('LLM call timed out'));
    }, opts.timeoutMs ?? 240_000);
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
        if (parsed.is_error) return reject(new Error(`LLM error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`LLM CLI failed (code ${code}): ${err || out.slice(0, 500)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extracts the first JSON value from model text (tolerates ```json fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON found in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error('Unterminated JSON in model output');
}

/** Calls the LLM and validates JSON output; retries once with the validation error on failure. */
export async function callLLMJson<T>(
  prompt: string,
  validate: (v: unknown) => T,
  opts: LLMOptions = {},
): Promise<T> {
  const system = (opts.system ?? '') + '\nRespond with a single JSON value only, no prose.';
  let lastErr: unknown;
  let p = prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callLLM(p, { ...opts, system });
    try {
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous answer was invalid: ${(e as Error).message}. Return corrected JSON only.`;
    }
  }
  throw lastErr;
}
