// The single swappable model-provider function. Every [model …] step goes through callModel().
import { spawn } from 'node:child_process';
import { z } from 'zod';

export interface ModelCall<T> {
  role: string; // e.g. "model_1 extract"
  prompt: string;
  /** Absolute paths of image files the model may read (passed to the CLI via --add-dir + Read tool). */
  imageFiles?: string[];
  /** Directory that contains the images. */
  imageDir?: string;
  schema: z.ZodType<T>;
  /** Deterministic stand-in used when MODEL_PROVIDER=mock. */
  mock: () => Promise<T> | T;
}

export const PROVIDER = process.env.MODEL_PROVIDER ?? 'claude-cli';

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  if (PROVIDER === 'mock') return call.schema.parse(await call.mock());
  let lastErr: unknown;
  let prompt = call.prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await claudeCli(prompt, call.imageDir);
      const json = extractJson(text);
      return call.schema.parse(json);
    } catch (err) {
      lastErr = err;
      console.warn(`[${call.role}] attempt ${attempt + 1} failed:`, (err as Error).message.slice(0, 400));
      prompt = `${call.prompt}\n\nYour previous answer was invalid (${(err as Error).message.slice(0, 300)}). Reply again with ONLY the JSON object, matching the format exactly.`;
    }
  }
  throw new Error(`${call.role} failed: ${(lastErr as Error)?.message}`);
}

function claudeCli(prompt: string, addDir?: string): Promise<string> {
  const args = ['-p', prompt, '--output-format', 'json'];
  if (addDir) args.push('--allowedTools', 'Read', '--add-dir', addDir);
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: addDir ?? process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let errOut = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('claude CLI timed out'));
    }, Number(process.env.MODEL_TIMEOUT_MS ?? 600_000));
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (errOut += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude CLI error: ${envelope.result ?? 'unknown'}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${errOut.slice(0, 300) || out.slice(0, 300)}`));
      }
    });
  });
}

/** Pull the first JSON object out of a model's text answer (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}
