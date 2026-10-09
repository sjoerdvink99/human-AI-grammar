import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The single provider boundary. Every model step in the design (model_1, model_2, model_3) goes through
 * callModel(). The current provider is the locally installed Claude Code CLI (`claude -p --output-format json`)
 * launched without the CLAUDECODE env var. To swap providers, re-implement this function only.
 */
export interface ModelRequest {
  role: 'model_1' | 'model_2' | 'model_3';
  system: string;
  prompt: string;
  schema: Record<string, unknown>; // JSON schema for structured output
  timeoutMs?: number;
}

const MODEL_FOR_ROLE: Record<ModelRequest['role'], string> = {
  model_1: process.env.MODEL_1 ?? 'haiku',
  model_2: process.env.MODEL_2 ?? 'haiku',
  model_3: process.env.MODEL_3 ?? 'haiku',
};

// Empty working directory so the CLI does not pick up project instructions.
const SANDBOX_CWD = mkdtempSync(join(tmpdir(), 'systemx-model-'));

export async function callModel<T>(req: ModelRequest): Promise<T> {
  if (process.env.MOCK_MODEL === '1') return mockModel(req) as T;

  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    req.prompt,
    '--output-format',
    'json',
    '--model',
    MODEL_FOR_ROLE[req.role],
    '--system-prompt',
    req.system,
    '--json-schema',
    JSON.stringify(req.schema),
    '--tools',
    '',
    '--no-session-persistence',
  ];

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: SANDBOX_CWD, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${req.role} timed out`));
    }, req.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${req.role}: claude exited with ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      else resolve(out);
    });
  });

  const envelope = JSON.parse(stdout) as { is_error?: boolean; result?: string; structured_output?: unknown };
  if (envelope.is_error) throw new Error(`${req.role}: ${envelope.result ?? 'model error'}`);
  if (envelope.structured_output !== undefined && envelope.structured_output !== null) return envelope.structured_output as T;
  // Fallback: parse JSON out of the text result.
  const text = envelope.result ?? '';
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`${req.role}: no JSON in model output`);
  return JSON.parse(match[0]) as T;
}

/** Deterministic stand-in used by tests (MOCK_MODEL=1). */
function mockModel(req: ModelRequest): unknown {
  if (req.role === 'model_3') {
    const ids = [...req.prompt.matchAll(/### group (\S+)/g)].map((m) => m[1]);
    return { groups: ids.map((id) => ({ groupId: id, bullets: [`Summary of ${id}`] })) };
  }
  return { title: req.role === 'model_1' ? 'Documented code title' : 'Generated slide title' };
}
