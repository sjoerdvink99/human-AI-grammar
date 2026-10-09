// The single entry point for every generative model step. Swap the provider here.
import { spawn } from 'node:child_process';
import { z } from 'zod';

export interface ModelCall<T> {
  /** Design role, e.g. "model_2" — used for logging and per-role configuration. */
  role: string;
  system: string;
  prompt: string;
  /** Absolute paths to images the model may look at. */
  images?: string[];
  /** JSON schema passed to the provider for structured output. */
  jsonSchema: object;
  /** Zod schema validating the output again on our side. */
  validate: z.ZodType<T>;
  timeoutMs?: number;
}

const MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default

function runClaude(args: string[], input: string, timeoutMs: number, cwd?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.write(input);
    child.stdin.end();
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}

export async function callModel<T>(call: ModelCall<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(call.jsonSchema)];
      args.push('--append-system-prompt', call.system);
      if (MODEL) args.push('--model', MODEL);
      let prompt = call.prompt;
      if (call.images?.length) {
        const dirs = [...new Set(call.images.map((p) => p.slice(0, p.lastIndexOf('/'))))];
        args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
        prompt +=
          '\n\nImage files (open each one with the Read tool before answering):\n' +
          call.images.map((p, k) => `[image ${k + 1}] ${p}`).join('\n');
      } else {
        args.push('--tools', '');
      }
      const started = Date.now();
      const raw = await runClaude(args, prompt, call.timeoutMs ?? 240_000);
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
      const value = envelope.structured_output ?? extractJson(String(envelope.result ?? ''));
      const parsed = call.validate.parse(value);
      console.log(`[${call.role}] ok in ${Date.now() - started} ms`);
      return parsed;
    } catch (e) {
      lastErr = e;
      console.warn(`[${call.role}] attempt ${i + 1} failed:`, (e as Error).message);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
