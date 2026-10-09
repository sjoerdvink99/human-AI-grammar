// Single model provider boundary. Swap the body of callModel() to change provider.
import { spawn } from 'node:child_process';

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';

/**
 * Call the model with a system prompt and a user prompt; returns the parsed JSON object the model emitted.
 * @param {{role: string, system: string, prompt: string}} req
 */
export async function callModel({ role, system, prompt }) {
  const text = await runClaudeCli(system, prompt);
  return parseJsonFromText(text, role);
}

function runClaudeCli(system, fullPrompt) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', MODEL, '--tools', '', '--system-prompt', system];
    const child = spawn('claude', args, { env, cwd: process.env.TMPDIR || '/tmp' });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, 180_000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`Model error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch (e) {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(fullPrompt);
  });
}

export function parseJsonFromText(text, role = 'model') {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
  if (start < 0 || end < start) throw new Error(`${role}: no JSON in model output`);
  return JSON.parse(candidate.slice(start, end + 1));
}
