// The one function every model step goes through. Swap the provider here.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  /** Claude model alias, e.g. "haiku", "sonnet", "opus". */
  model: string;
  system: string;
  prompt: string;
  /** JSON schema for structured output. */
  schema: object;
  timeoutMs?: number;
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
let running = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (running < MAX_CONCURRENT) { running++; return; }
  await new Promise<void>((r) => queue.push(r));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function callModel<T>(req: ModelRequest): Promise<T> {
  await acquire();
  try {
    return await runClaude<T>(req);
  } finally {
    release();
  }
}

function runClaude<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', req.model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
  ];
  return new Promise((resolve, reject) => {
    // Run from the temp dir so no project CLAUDE.md or settings leak into the context.
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir() });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, req.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? parsed.subtype}`));
        if (parsed.structured_output !== undefined) return resolve(parsed.structured_output as T);
        // Fallback: parse JSON from the text result.
        const m = String(parsed.result ?? '').match(/\{[\s\S]*\}/);
        if (m) return resolve(JSON.parse(m[0]) as T);
        reject(new Error('Model returned no structured output'));
      } catch {
        reject(new Error(`claude exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(req.prompt);
  });
}
