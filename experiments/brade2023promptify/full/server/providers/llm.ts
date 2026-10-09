/**
 * The single provider boundary for every generative model step.
 *
 * All model_1 (language model), model_3 (text-to-image, realised as SVG drawing) and
 * model_5 (image captioning) calls go through `callModel`. It shells out to the locally
 * installed Claude Code CLI (`claude -p --output-format json`) with CLAUDECODE removed
 * from the environment. Swap the body of `callModel` to change provider.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCall {
  prompt: string;
  system?: string;
  /** Built-in CLI tools the model may use (e.g. ["Read"] for captioning). Default: none. */
  tools?: string[];
  /** Extra directories the model may read. */
  addDirs?: string[];
  /** Model alias; falls back to CLAUDE_MODEL env, then the CLI default. */
  model?: string;
  timeoutMs?: number;
}

export class ModelError extends Error {}

export async function callModel(call: ModelCall): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--no-session-persistence'];
  const model = call.model ?? process.env.CLAUDE_MODEL;
  if (model) args.push('--model', model);
  if (call.system) args.push('--system-prompt', call.system);
  const tools = call.tools ?? [];
  args.push('--tools', tools.join(','));
  if (tools.length) args.push('--allowedTools', ...tools);
  for (const d of call.addDirs ?? []) args.push('--add-dir', d);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      env,
      cwd: call.addDirs?.[0] ?? os.tmpdir(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError('Model call timed out'));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError(`Could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new ModelError(String(parsed.result ?? 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new ModelError(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.write(call.prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON object from model text (tolerates code fences and prose). */
export function parseJsonObject<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new ModelError('Model did not return JSON');
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Call the model expecting JSON; validate with `check`, retry once on failure. */
export async function callModelJson<T>(call: ModelCall, check: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel(
        attempt === 0 ? call : { ...call, prompt: call.prompt + '\n\nReturn ONLY valid JSON, nothing else.' },
      );
      return check(parseJsonObject(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new ModelError(String(lastErr));
}
