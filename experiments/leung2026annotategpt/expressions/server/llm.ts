/**
 * The single model-provider boundary. Every model step (model_1 generate, model_2 generate)
 * goes through callModel(). To swap providers, replace the body of runProvider().
 *
 * Current provider: the locally installed Claude Code CLI, run as
 *   claude -p --output-format json
 * with CLAUDECODE removed from the environment so it can be started from inside a Claude session.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import type { ZodType } from 'zod';

export interface ModelRequest {
  /** The full prompt. */
  prompt: string;
  /** System prompt that sets the model's role (distinct per model_n). */
  system: string;
  /** Optional image files the model may look at (absolute paths). */
  imagePaths?: string[];
  /** Optional model alias, e.g. "sonnet"; defaults to env CLAUDE_MODEL or CLI default. */
  model?: string;
  timeoutMs?: number;
}

async function runProvider(req: ModelRequest): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--system-prompt', req.system];
  const model = req.model ?? process.env.CLAUDE_MODEL;
  if (model) args.push('--model', model);
  if (req.imagePaths?.length) {
    const dirs = [...new Set(req.imagePaths.map((p) => path.dirname(p)))];
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
  } else {
    args.push('--tools', '');
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 500)}`));
      }
    });
    let prompt = req.prompt;
    if (req.imagePaths?.length) {
      prompt += `\n\nImage file(s) to look at with the Read tool:\n${req.imagePaths.join('\n')}`;
    }
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object/array out of a model's text answer. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model and validate its JSON answer against a schema; one retry on invalid output. */
export async function callModel<T>(req: ModelRequest, schema: ZodType<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await runProvider(
      attempt === 0
        ? req
        : { ...req, prompt: `${req.prompt}\n\nYour previous answer was not valid JSON for the schema (${String(lastError)}). Answer with JSON only.` },
    );
    try {
      return schema.parse(extractJson(text));
    } catch (e) {
      lastError = e;
    }
  }
  throw new Error(`Model output failed validation: ${String(lastError)}`);
}
