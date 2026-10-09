// The single model-provider seam. Every language-model step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap by replacing this function.
import { spawn } from 'node:child_process';

export interface ModelCall {
  role: string; // e.g. "model_2 assign" — for logging
  system: string;
  prompt: string;
  timeoutMs?: number;
}

export async function callModel(call: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--append-system-prompt', call.system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${call.role}: model call timed out`));
    }, call.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${call.role}: claude exited ${code}: ${err || out}`.slice(0, 800)));
      else resolve(out);
    });
    child.stdin.end(call.prompt); // prompt via stdin avoids argv length limits
  });
  const envelope = JSON.parse(stdout) as { result?: string; is_error?: boolean };
  if (envelope.is_error || typeof envelope.result !== 'string') {
    throw new Error(`${call.role}: model returned an error: ${String(envelope.result).slice(0, 400)}`);
  }
  console.log(`[llm] ${call.role} ok in ${Date.now() - started} ms`);
  return envelope.result;
}

/** Pull the first JSON object/array out of a model reply (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = candidate[start];
  const close = open === '{' ? '}' : ']';
  const end = candidate.lastIndexOf(close);
  return JSON.parse(candidate.slice(start, end + 1));
}
