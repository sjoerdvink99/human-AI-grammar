import { spawn } from 'node:child_process';

/**
 * The single model-provider entry point. Every text-model step goes through here, so the
 * provider can be swapped (e.g. for the Anthropic SDK) by changing only this function.
 *
 * Current provider: the locally installed Claude Code CLI, `claude -p --output-format json`,
 * started with CLAUDECODE removed from the environment.
 */
export interface ModelRequest {
  /** system-style instructions for the role this call plays */
  system: string;
  /** the user prompt, built only from the representations in the preceding state */
  prompt: string;
  /** model alias; defaults to DEBRIEF_MODEL or 'sonnet' */
  model?: string;
  timeoutMs?: number;
}

export async function callModel(req: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    req.prompt,
    '--output-format',
    'json',
    '--model',
    req.model ?? process.env.DEBRIEF_MODEL ?? 'sonnet',
    '--system-prompt',
    req.system,
    '--tools',
    '',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      env,
      cwd: process.env.TMPDIR ?? '/tmp',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, req.timeoutMs ?? 180_000);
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
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 400)}`));
      }
    });
  });
}

/** Extract the first JSON value from a model response (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = body[start];
  const close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
