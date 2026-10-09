// The single swap point for model calls. Every [model …] step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with the CLAUDECODE environment variable removed.
import { spawn } from 'node:child_process';

export interface ModelRequest {
  prompt: string;
  /** Image files the model may read (absolute paths). Enables the Read tool when present. */
  imageFiles?: string[];
  /** Directory the CLI runs in (and may read from). */
  cwd?: string;
  timeoutMs?: number;
}

export type Provider = (req: ModelRequest) => Promise<string>;

const claudeCli: Provider = (req) =>
  new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', req.prompt, '--output-format', 'json'];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    if (req.imageFiles?.length) {
      args.push('--allowedTools', 'Read');
      if (req.cwd) args.push('--add-dir', req.cwd);
    } else {
      args.push('--disallowedTools', 'Bash,Edit,Write,Read,WebFetch,WebSearch,Glob,Grep,Task');
    }
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      cwd: req.cwd ?? process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('model call timed out'));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${err || out.slice(0, 500)}`));
      }
    });
  });

let provider: Provider = claudeCli;

/** Replace the provider (e.g. with an API client or a stub in tests). */
export function setProvider(p: Provider) {
  provider = p;
}

/** Calls the model and parses the first JSON object in its reply. */
export async function callModel<T>(req: ModelRequest, validate: (x: unknown) => T, retries = 1): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const text = await provider(req);
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}
