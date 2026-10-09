/**
 * The single model-provider boundary. Every model step in the design goes through `callModel`.
 * Current provider: the local Claude Code CLI (`claude -p --output-format json`), started with
 * CLAUDECODE removed from the environment. Swap `runProvider` to change providers.
 */
import { spawn } from 'node:child_process';

export type ModelRole = 'model_1' | 'model_2' | 'model_3' | 'model_4' | 'model_5';

/** Role configurations: model_1 LLM writer, model_2 text embedder, model_3 image generator (SVG),
 *  model_4 image/text embedder + matcher, model_5 captioner. */
const ROLE_MODEL: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet',
  model_2: process.env.MODEL_2 ?? 'haiku',
  model_3: process.env.MODEL_3 ?? 'sonnet',
  model_4: process.env.MODEL_4 ?? 'haiku',
  model_5: process.env.MODEL_5 ?? 'haiku',
};

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() { active--; queue.shift()?.(); }

async function runProvider(model: string, system: string, prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--model', model, '--tools', '',
    '--no-session-persistence', '--system-prompt', system];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON value from a model reply (tolerates code fences / surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  try { return JSON.parse(body); } catch { /* fall through */ }
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start], close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call a model role. With `validate`, the reply is parsed as JSON and checked; one retry on failure.
 */
export async function callModel<T>(
  role: ModelRole,
  system: string,
  prompt: string,
  validate: (v: unknown) => T,
): Promise<T> {
  await acquire();
  try {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const text = await runProvider(ROLE_MODEL[role], system, prompt);
        return validate(extractJson(text));
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  } finally {
    release();
  }
}
