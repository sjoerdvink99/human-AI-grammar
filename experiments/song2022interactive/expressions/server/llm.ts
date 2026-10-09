import { spawn } from 'node:child_process';

/**
 * The single model-provider function. Every model step goes through here.
 * Implementation: the locally installed Claude Code CLI, `claude -p --output-format json`,
 * started with CLAUDECODE removed from the environment. Swap this function to change provider.
 * Returns the parsed JSON object the model produced (the prompt must ask for JSON only).
 */
export async function callModel(role: string, prompt: string, opts: { timeoutMs?: number } = {}): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${role}: model call timed out`)); }, opts.timeoutMs ?? 300_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${role}: claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  const envelope = JSON.parse(stdout) as { result?: string; is_error?: boolean };
  if (envelope.is_error || typeof envelope.result !== 'string') throw new Error(`${role}: model returned an error: ${stdout.slice(0, 500)}`);
  console.log(`[model] ${role} finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return extractJson(envelope.result, role);
}

export function extractJson(text: string, role = 'model'): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[{[]/);
  if (start < 0) throw new Error(`${role}: no JSON in model output: ${text.slice(0, 300)}`);
  const open = candidate[start], close = open === '{' ? '}' : ']';
  const end = candidate.lastIndexOf(close);
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch (e) {
    throw new Error(`${role}: invalid JSON from model: ${(e as Error).message}`);
  }
}
