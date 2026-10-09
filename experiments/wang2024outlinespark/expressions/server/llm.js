// The single model-provider boundary. Every [model ...] step calls callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel() and keep its contract:
//   callModel({ system, prompt }) -> Promise<any>  (the parsed JSON the model returned)
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

function runCli(args, input) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // the CLI refuses to nest inside a Claude Code session otherwise
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited with ${code}: ${err || out}`.slice(0, 2000)));
      else resolve(out);
    });
    child.stdin.end(input);
  });
}

/** Pull the first JSON object/array out of a model's text reply. */
export function parseJsonReply(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model reply contained no JSON');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

export async function callModel({ system, prompt }) {
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system + '\nRespond with a single JSON value only, no prose, no code fences.',
  ];
  if (MODEL) args.push('--model', MODEL);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runCli(args, prompt);
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new Error(`model error: ${envelope.result}`);
      return parseJsonReply(String(envelope.result ?? ''));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
