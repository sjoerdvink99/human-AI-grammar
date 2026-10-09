// Single provider boundary for every model step. Swap the body of callModel() to change provider.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';

const MODEL = process.env.CLAUDE_MODEL || 'haiku';
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS || 180000);

/**
 * Send a prompt to the model and return the parsed JSON object it answers with.
 * @param {string} prompt
 * @param {{system?: string}} [opts]
 * @returns {Promise<any>}
 */
export async function callModel(prompt, opts = {}) {
  const raw = await runClaude(prompt, opts.system);
  return parseJsonAnswer(raw);
}

function runClaude(prompt, system) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', MODEL, '--tools', ''];
    if (system) args.push('--append-system-prompt', system);
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch (e) {
        reject(new Error(`could not parse CLI envelope: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function parseJsonAnswer(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model answer contained no JSON');
  const open = body[start], close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
