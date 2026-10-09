// The single model-provider boundary. Every [model …] step goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap this function to change provider.
import { spawn } from 'node:child_process';
import path from 'node:path';

export type ModelRole = 'model_1' | 'model_3';

const MODEL_CONFIG: Record<ModelRole, { model: string; timeoutMs: number }> = {
  // model_1: multimodal reasoning model (labels, suggestions, actions, asset queries)
  model_1: { model: process.env.MODEL_1 || 'sonnet', timeoutMs: 180_000 },
  // model_3: retrieval/matching model (picks an asset for a query)
  model_3: { model: process.env.MODEL_3 || 'haiku', timeoutMs: 90_000 },
};

export interface ModelCall {
  role: ModelRole;
  system: string;
  prompt: string;
  schema: object; // JSON schema for structured output
  images?: string[]; // absolute paths of PNG files the model may read
}

export async function callModel<T = unknown>(call: ModelCall): Promise<T> {
  const cfg = MODEL_CONFIG[call.role];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  let prompt = call.prompt;
  const args = ['-p', '--output-format', 'json', '--model', cfg.model, '--no-session-persistence',
    '--system-prompt', call.system, '--json-schema', JSON.stringify(call.schema)];
  let cwd = process.cwd();
  if (call.images?.length) {
    const dir = path.dirname(call.images[0]);
    cwd = dir;
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', dir);
    prompt += `\n\nUse the Read tool to view these image files before answering:\n${call.images.map((p) => `- ${p}`).join('\n')}`;
  } else {
    args.push('--tools', '');
  }
  // The prompt goes on stdin (variadic flags such as --add-dir would otherwise swallow it).

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin.end(prompt);
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${call.role} timed out`)); }, cfg.timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  const parsed = JSON.parse(stdout);
  console.log(`[${call.role}/${cfg.model}] ${Date.now() - started}ms ${parsed.is_error ? 'ERROR' : 'ok'}`);
  if (parsed.is_error) throw new Error(`model error: ${parsed.result ?? parsed.subtype}`);
  if (parsed.structured_output !== undefined) return parsed.structured_output as T;
  // Fallback: parse JSON out of the text result.
  const text: string = parsed.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no JSON');
  return JSON.parse(m[0]) as T;
}
