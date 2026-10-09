// Single provider boundary for every [model ...] step.
// Swap the implementation of callModel() to change provider.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const workDir = mkdtempSync(join(tmpdir(), 'systemx-llm-'));

/**
 * Call the model with a system prompt and a user prompt; resolves to the model's text.
 * @param {{system: string, prompt: string, timeoutMs?: number}} opts
 * @returns {Promise<string>}
 */
export function callModel({ system, prompt, timeoutMs = 180000 }) {
  if (process.env.MOCK_LLM) return Promise.resolve(globalThis.__mockLLM?.({ system, prompt }) ?? '{}');
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--append-system-prompt', system];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn('claude', args, { env, cwd: workDir, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'Model error'));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out}`.slice(0, 800)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object/array from model text. */
export function extractJSON(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = body[start], close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call the model expecting JSON; validate with `validate` (throws on invalid). Retries once,
 * telling the model what was wrong.
 */
export async function callModelJSON({ system, prompt, validate, retries = 1 }) {
  let lastErr;
  let p = prompt;
  for (let i = 0; i <= retries; i++) {
    try {
      const text = await callModel({ system, prompt: p });
      return validate(extractJSON(text));
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous answer was invalid (${e.message}). Reply with valid JSON only, exactly matching the format.`;
    }
  }
  throw lastErr;
}
