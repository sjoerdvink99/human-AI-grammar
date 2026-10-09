// The single model-provider entry point. Swap the body of `callModel` to change provider.
import { spawn } from 'node:child_process';

export interface ModelRequest {
  role: 'model_1' | 'model_2' | 'model_3';
  system: string;
  prompt: string;
}

const MODEL = process.env.MODEL ?? 'haiku';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 120_000);

/** Calls the locally installed Claude Code CLI (`claude -p --output-format json`) and returns the text result. */
export async function callModel(req: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--model', MODEL, '--system-prompt', req.system];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${req.role} timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${req.role}: ${parsed.result ?? 'model error'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${req.role} failed (exit ${code}): ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(req.prompt);
  });
}

/** Calls the model and parses a JSON object from its reply; retries once on invalid JSON or failed validation. */
export async function callModelJSON<T>(req: ModelRequest, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? req.prompt : `${req.prompt}\n\nYour previous reply was invalid (${String(lastErr)}). Reply with the JSON object only.`;
    const text = await callModel({ ...req, prompt });
    try {
      return validate(extractJSON(text));
    } catch (e) {
      lastErr = e instanceof Error ? e.message : e;
    }
  }
  throw new Error(`${req.role}: invalid output (${String(lastErr)})`);
}

export function extractJSON(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object found');
  return JSON.parse(body.slice(start, end + 1));
}
