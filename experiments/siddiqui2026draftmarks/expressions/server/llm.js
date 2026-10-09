// Single provider boundary for every model step. Swap this function to change provider.
import { spawn } from 'node:child_process';
import os from 'node:os';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * callModel({ system, prompt }) -> Promise<string>
 * Runs the locally installed Claude Code CLI: `claude -p --output-format json`,
 * with CLAUDECODE removed from the environment. Returns the model's text result.
 */
export function callModel({ system, prompt }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (system) args.push('--append-system-prompt', system);
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, {
      env,
      cwd: os.tmpdir(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch (e) {
        reject(new Error('Could not parse CLI output: ' + out.slice(0, 300)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from a model reply (tolerates code fences / prose). */
export function parseJsonReply(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('No JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}
