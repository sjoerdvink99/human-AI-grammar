import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCallOptions {
  /** Optional model alias passed to the CLI (e.g. "sonnet", "haiku"); env MUSIC_LLM_MODEL overrides the default. */
  model?: string;
  timeoutMs?: number;
}

/**
 * The single provider boundary for every model step. Currently runs the locally installed
 * Claude Code CLI in print mode (`claude -p --output-format json`) with CLAUDECODE removed from the
 * environment. Swap the body of this function to use a different provider.
 */
export async function callModel(prompt: string, opts: ModelCallOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const model = opts.model ?? process.env.MUSIC_LLM_MODEL;
  const args = ['-p', '--output-format', 'json'];
  if (model) args.push('--model', model);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${(opts.timeoutMs ?? 240000) / 1000}s`));
    }, opts.timeoutMs ?? 240000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start the claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout) as { result?: string; is_error?: boolean };
        if (parsed.is_error || typeof parsed.result !== 'string') {
          reject(new Error(`Model returned an error: ${parsed.result ?? stderr ?? 'unknown'}`));
        } else resolve(parsed.result);
      } catch {
        reject(new Error(`claude CLI exited with code ${code}: ${(stderr || stdout).slice(0, 500)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extracts the first JSON object from model text (tolerates code fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}
