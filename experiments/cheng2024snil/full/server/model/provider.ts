// The single model entry point. Every [model_n op] step calls callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`), started
// without the CLAUDECODE environment variable. To swap providers, replace the body of callModel().
import { spawn } from 'node:child_process';

export interface ModelCall {
  role: 'model_1' | 'model_2' | 'model_3';
  system: string;
  prompt: string;
  schema: object; // JSON Schema for the structured output
  tier?: 'small' | 'large';
}

const MODEL_BY_TIER = { small: process.env.SMALL_MODEL ?? 'haiku', large: process.env.LARGE_MODEL ?? 'sonnet' };
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180000);

export async function callModel<T>(call: ModelCall): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    call.prompt,
    '--output-format', 'json',
    '--model', MODEL_BY_TIER[call.tier ?? 'large'],
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.schema),
    '--tools', '',
  ];
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${call.role} timed out after ${TIMEOUT_MS} ms`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start the claude CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${call.role}: claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  let parsed: any;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: unreadable CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error) throw new Error(`${call.role}: ${parsed.result ?? parsed.subtype ?? 'model error'}`);
  if (parsed.structured_output) return parsed.structured_output as T;
  // fallback: JSON in the text result
  const text: string = parsed.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error(`${call.role}: no JSON in model output`);
  return JSON.parse(m[0]) as T;
}
