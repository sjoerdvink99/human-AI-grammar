// The single swap point for the model provider.
// Current implementation: the locally installed Claude Code CLI in print mode
//   claude -p --output-format json --json-schema <schema> --system-prompt <...> --model <...>
// started with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';

export interface ModelConfig {
  /** design actor: model_1 or model_2 */
  role: 'model_1' | 'model_2';
  model: string;
  systemPrompt: string;
}

export interface ModelRequest {
  config: ModelConfig;
  prompt: string;
  /** JSON schema the output must follow */
  schema: object;
  timeoutMs?: number;
}

export const MODEL_1: Omit<ModelConfig, 'systemPrompt'> = {
  role: 'model_1',
  model: process.env.MODEL_1 ?? 'sonnet',
};
export const MODEL_2: Omit<ModelConfig, 'systemPrompt'> = {
  role: 'model_2',
  model: process.env.MODEL_2 ?? 'haiku',
};

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? 'claude';

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', req.config.model,
    '--system-prompt', req.config.systemPrompt,
    '--json-schema', JSON.stringify(req.schema),
    '--tools', '',
    '--no-session-persistence',
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call (${req.config.role}) timed out`));
    }, req.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start Claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`Claude CLI exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Claude CLI returned non-JSON output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 500)}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  // fallback: parse JSON from the text result
  const text = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Model returned no JSON');
  return JSON.parse(m[0]) as T;
}
