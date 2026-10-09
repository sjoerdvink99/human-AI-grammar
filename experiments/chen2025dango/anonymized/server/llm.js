// The single swappable model provider. Every model step in the design calls callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.SYSTEMX_MODEL || ''; // e.g. "sonnet"; empty = CLI default
const TIMEOUT_MS = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS || 180000);

function runClaude(system, prompt) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--system-prompt', system, '--tools', '', '--no-session-persistence'];
    if (MODEL) args.push('--model', MODEL);
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`model error: ${envelope.result || envelope.subtype}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${err || out}`.slice(0, 2000)));
      }
    });
    child.stdin.end(prompt);
  });
}

export function parseJsonLoose(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start], close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call the model and return validated JSON.
 * @param {{system: string, prompt: string, validate: (x:any)=>string|null}} req
 *   validate returns an error message or null; on failure the call is retried once with the error.
 */
export async function callModel({ system, prompt, validate }) {
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid: ${lastErr}\nReturn ONLY valid JSON in the required shape.`;
    const text = await runClaude(system + '\nRespond with a single JSON value only, no prose, no markdown fences.', p);
    try {
      const value = parseJsonLoose(text);
      const problem = validate ? validate(value) : null;
      if (!problem) return value;
      lastErr = problem;
    } catch (e) {
      lastErr = e.message;
    }
  }
  throw new Error(`model output failed validation: ${lastErr}`);
}
