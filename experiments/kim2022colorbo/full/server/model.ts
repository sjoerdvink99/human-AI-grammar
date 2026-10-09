// The single entry point for every model step. Swap the provider here.
import { spawn } from 'node:child_process';

export interface ModelCallOptions {
  /** system prompt describing the model's role for this operation */
  system: string;
  /** user prompt built only from the representations in the preceding state */
  prompt: string;
  timeoutMs?: number;
}

const PROVIDER = process.env.MODEL_PROVIDER ?? 'claude-cli';

/** Calls the model and returns the parsed JSON object it produced. */
export async function callModel<T = unknown>(opts: ModelCallOptions): Promise<T> {
  switch (PROVIDER) {
    case 'claude-cli':
      return parseJsonFromText<T>(await callClaudeCli(opts));
    default:
      throw new Error(`Unknown MODEL_PROVIDER "${PROVIDER}"`);
  }
}

function callClaudeCli({ system, prompt, timeoutMs = 240_000 }: ModelCallOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`Could not parse claude CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

export function parseJsonFromText<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1)) as T;
}
