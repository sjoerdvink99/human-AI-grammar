// The one place that talks to a model provider. Swap the body of `callModel` to change provider.
// The current provider is the local Claude Code CLI: `claude -p --output-format json`, started with
// CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelRequest {
  /** Model role from the design (model_1, model_2, model_3); used for logging and per-role config. */
  role: 'model_1' | 'model_2' | 'model_3';
  system: string;
  prompt: string;
  /** Directories the model may read image files from (vision roles). */
  imageDirs?: string[];
  timeoutMs?: number;
}

const ROLE_CONFIG: Record<ModelRequest['role'], { model?: string }> = {
  model_1: { model: process.env.MODEL_1 },
  model_2: { model: process.env.MODEL_2 },
  model_3: { model: process.env.MODEL_3 },
};

export async function callModel(req: ModelRequest): Promise<string> {
  const args = ['-p', req.prompt, '--output-format', 'json', '--append-system-prompt', req.system];
  const cfg = ROLE_CONFIG[req.role];
  if (cfg.model) args.push('--model', cfg.model);
  if (req.imageDirs?.length) {
    args.push('--allowedTools', 'Read');
    for (const d of req.imageDirs) args.push('--add-dir', d);
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${req.role}: model call timed out`));
    }, req.timeoutMs ?? 6 * 60_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${req.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  let parsed: { result?: string; is_error?: boolean };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`${req.role}: could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error || typeof parsed.result !== 'string') {
    throw new Error(`${req.role}: model error: ${String(parsed.result).slice(0, 300)}`);
  }
  console.log(`[model] ${req.role} answered in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return parsed.result;
}

/** Pull the first JSON value out of a model answer (tolerates ```json fences and prose around it). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[\[{]/);
  if (start < 0) throw new Error('no JSON in model answer');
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
  throw new Error('unterminated JSON in model answer');
}

/** Call the model and validate its JSON answer; retry with the validation error when it fails. */
export async function callModelJson<T>(req: ModelRequest, validate: (v: unknown) => T, attempts = 2): Promise<T> {
  let lastErr: unknown;
  let prompt = req.prompt;
  for (let i = 0; i < attempts; i++) {
    try {
      const text = await callModel({ ...req, prompt });
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      console.warn(`[model] ${req.role} attempt ${i + 1} failed: ${(e as Error).message}`);
      prompt = `${req.prompt}\n\nYour previous answer was rejected: ${(e as Error).message}. Answer again with ONLY valid JSON in the required shape.`;
    }
  }
  throw lastErr;
}
