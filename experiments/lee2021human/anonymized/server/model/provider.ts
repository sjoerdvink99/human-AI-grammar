// The single model-provider function. Every [model …] step goes through callModel().
// Current provider: the local Claude Code CLI (`claude -p --output-format json`) with CLAUDECODE removed.
// To swap providers, replace the body of callModel() only.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  /** Role/system instructions for this model operation. */
  system: string;
  /** User content: the serialized representations of the preceding state. */
  prompt: string;
  /** Absolute paths of images the model may look at (read with the CLI's Read tool). */
  imagePaths?: string[];
  timeoutMs?: number;
}

export async function callModel(req: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', req.system];
  let prompt = req.prompt;
  if (req.imagePaths?.length) {
    args.push('--allowedTools', 'Read', '--max-turns', '6');
    prompt += `\n\nUse the Read tool to look at these image file(s) before answering:\n${req.imagePaths.join('\n')}`;
  } else {
    args.push('--max-turns', '2', '--disallowedTools', 'Bash Edit Write Read WebFetch WebSearch Glob Grep Task');
  }
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error || typeof parsed.result !== 'string') {
          return reject(new Error(`Model error: ${parsed.result ?? parsed.subtype ?? 'unknown'}`));
        }
        resolve(parsed.result);
      } catch {
        reject(new Error(`Model CLI failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences / prose). */
export function parseJsonObject(text: string): any {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model, parse JSON, validate; retry once with the validation error fed back. */
export async function callModelJson<T>(req: ModelRequest, validate: (x: any) => T): Promise<T> {
  let lastErr: unknown;
  let prompt = req.prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return validate(parseJsonObject(await callModel({ ...req, prompt })));
    } catch (e: any) {
      lastErr = e;
      prompt = `${req.prompt}\n\nYour previous reply was invalid (${e?.message ?? e}). Reply again with valid JSON only.`;
    }
  }
  throw lastErr;
}
