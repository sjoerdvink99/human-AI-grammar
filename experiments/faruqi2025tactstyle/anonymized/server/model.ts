/**
 * The single model-provider function. Every model step in the design
 * ([model train], [model generate]~) goes through callModel(), so the
 * provider can be swapped by changing this file only.
 *
 * Current provider: the locally installed Claude Code CLI, run as
 *   claude -p --output-format json
 * with the CLAUDECODE environment variable removed.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ModelCallOptions {
  /** Directory with files (e.g. PNG images) the model may read. Enables the Read tool. */
  readableDir?: string;
  model?: string;
  timeoutMs?: number;
}

export interface ModelResult {
  text: string;
  costUsd?: number;
  durationMs?: number;
}

const DEFAULT_MODEL = process.env.SYSTEMX_MODEL ?? 'sonnet';

export async function callModel(prompt: string, opts: ModelCallOptions = {}): Promise<ModelResult> {
  const args = ['-p', '--output-format', 'json', '--model', opts.model ?? DEFAULT_MODEL];
  if (opts.readableDir) {
    args.push('--allowedTools', 'Read', '--add-dir', opts.readableDir);
  } else {
    args.push('--disallowedTools', 'Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Task');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;
  // Run in an empty scratch directory so the CLI does not pick up project context.
  const cwd = opts.readableDir ?? mkdtempSync(join(tmpdir(), 'systemx-'));

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, opts.timeoutMs ?? 240_000);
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
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? 'unknown'}`));
        resolve({ text: String(parsed.result ?? ''), costUsd: parsed.total_cost_usd, durationMs: parsed.duration_ms });
      } catch {
        reject(new Error(`Model CLI failed (exit ${code}): ${err || out}`.slice(0, 2000)));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('No JSON object in model output');
  return JSON.parse(candidate.slice(start, end + 1));
}
