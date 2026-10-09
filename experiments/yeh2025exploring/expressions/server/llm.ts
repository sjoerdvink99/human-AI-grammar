// The single provider boundary for every language-model step (model_2, model_4, model_5, model_6).
// Swap the body of callLLM to use another provider; everything else stays the same.
import { spawn } from 'node:child_process';

export interface LLMRequest {
  role: string; // which design actor/operation is calling, e.g. "model_6 modify"
  system: string;
  prompt: string;
}

const MODEL = process.env.SYSTEMX_CLAUDE_MODEL; // optional, e.g. "sonnet"
const TIMEOUT_MS = Number(process.env.SYSTEMX_LLM_TIMEOUT_MS ?? 180_000);

export async function callLLM(req: LLMRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', req.system];
  if (MODEL) args.push('--model', MODEL);
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${req.role}: LLM call timed out`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      console.log(`[llm] ${req.role} finished in ${Date.now() - started} ms (exit ${code})`);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${req.role}: ${parsed.result ?? 'LLM error'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${req.role}: could not parse CLI output (exit ${code}): ${err || out.slice(0, 300)}`));
      }
    });
    child.stdin.write(req.prompt);
    child.stdin.end();
  });
}

/** Call the LLM and parse a JSON value out of its reply, validating with `check`. Retries up to twice, telling the model what was wrong. */
export async function callLLMJson<T>(req: LLMRequest, check: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    const text = await callLLM(attempt === 0 ? req : {
      ...req,
      prompt: req.prompt + `\n\nYour previous reply was not valid (${(lastErr as Error).message}). Reply with ONLY the JSON value, no prose, no code fences.`,
    });
    try {
      return check(extractJson(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`${req.role}: invalid model output (${(lastErr as Error)?.message})`);
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON found');
  const open = body[start];
  const close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

export function asStringArray(v: unknown, n?: number): string[] {
  if (!Array.isArray(v)) throw new Error('expected array');
  const arr = v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean);
  if (n !== undefined && arr.length < n) throw new Error(`expected ${n} items, got ${arr.length}`);
  return n === undefined ? arr : arr.slice(0, n);
}

/** Validate an object {"0": "...", "1": "...", ...} with exactly keys 0..n-1 into an array. */
export function asIndexedLabels(v: unknown, n: number): string[] {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('expected an object keyed by index');
  const o = v as Record<string, unknown>;
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const s = o[String(i)];
    if (typeof s !== 'string' || !s.trim()) throw new Error(`missing label for key "${i}"`);
    out.push(s.trim());
  }
  return out;
}
