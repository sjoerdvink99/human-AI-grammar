import { spawn } from 'node:child_process';

/**
 * The single model-provider boundary. Every model step (model_1 and model_2) calls this.
 * Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
 * started with CLAUDECODE removed from the environment. Swap the body to change provider.
 */
export interface ModelCall {
  /** which design role is calling, for logging (e.g. "model_1 decompose") */
  role: string;
  system: string;
  prompt: string;
  /** JSON Schema for structured output */
  schema: object;
  model?: string;
  timeoutMs?: number;
}

const DEFAULT_MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);

let running = 0;
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

export async function callModel<T>(call: ModelCall): Promise<T> {
  return slot(() => callClaudeCli<T>(call));
}

function callClaudeCli<T>(call: ModelCall): Promise<T> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', call.model ?? DEFAULT_MODEL,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  return new Promise<T>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${call.role}: model call timed out`));
    }, call.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      console.log(`[model] ${call.role} finished in ${((Date.now() - started) / 1000).toFixed(1)}s (exit ${code})`);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`${call.role}: ${env.result ?? 'model error'}`));
        let value = env.structured_output;
        if (value === undefined) value = extractJson(String(env.result ?? ''));
        resolve(value as T);
      } catch (e) {
        reject(new Error(`${call.role}: could not parse CLI output (exit ${code}): ${err || out.slice(0, 300)}`));
      }
    });
    child.stdin.end(call.prompt);
  });
}

function extractJson(s: string): unknown {
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = m ? m[1] : s;
  const start = body.search(/[[{]/);
  return JSON.parse(body.slice(start));
}
