// The single model-provider boundary. Every [model …] step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of runClaudeCli (or add another provider) — callers don't change.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ModelCall {
  /** which model role in the design: model_1 or model_2 */
  role: 'model_1' | 'model_2';
  system: string;
  prompt: string;
  /** JSON schema for structured output */
  schema: object;
  /** validates the parsed output; returns an error message or null. Invalid outputs are retried once. */
  validate?: (out: any) => string | null;
}

const CACHE_DIR = path.resolve('.cache');
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 300_000);
const MODEL = process.env.CLAUDE_MODEL; // e.g. "sonnet"; unset = CLI default

export async function callModel<T>(call: ModelCall): Promise<T> {
  const key = crypto
    .createHash('sha256')
    .update(JSON.stringify([call.role, call.system, call.prompt, call.schema, MODEL ?? '']))
    .digest('hex')
    .slice(0, 24);
  const cacheFile = path.join(CACHE_DIR, `${call.role}-${key}.json`);
  // None of the design's model steps is generative (~), so identical inputs may reuse results.
  if (process.env.MODEL_CACHE !== 'off' && fs.existsSync(cacheFile)) {
    return JSON.parse(fs.readFileSync(cacheFile, 'utf8')) as T;
  }
  let out: unknown;
  for (let attempt = 1; ; attempt++) {
    const t0 = Date.now();
    out = await runClaudeCli(call);
    const err = call.validate?.(out) ?? null;
    console.log(`[${call.role}] model call ${Date.now() - t0} ms${err ? ` — invalid: ${err}` : ''}`);
    if (!err) break;
    if (attempt >= 2) throw new Error(`${call.role} output invalid: ${err}`);
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(cacheFile, JSON.stringify(out));
  return out as T;
}

function runClaudeCli(call: ModelCall): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(call.schema),
    '--system-prompt', call.system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (MODEL) args.push('--model', MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(stdout);
        if (env.is_error) return reject(new Error(`model error: ${env.result ?? 'unknown'}`));
        if (env.structured_output !== undefined) return resolve(env.structured_output);
        // fall back to parsing the text result
        const text = String(env.result ?? '');
        const m = text.match(/\{[\s\S]*\}/);
        if (!m) return reject(new Error('model returned no JSON'));
        resolve(JSON.parse(m[0]));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${stderr.slice(0, 500) || stdout.slice(0, 500)}`));
      }
    });
    child.stdin.write(call.prompt);
    child.stdin.end();
  });
}
