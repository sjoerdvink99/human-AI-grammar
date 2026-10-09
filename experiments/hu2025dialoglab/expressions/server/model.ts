// The single model-provider function. Every [model generate]~ step in the design goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`), started with
// CLAUDECODE removed from the environment. Swap this file to change provider.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  system: string;
  prompt: string;
  /** Optional JSON schema; when present the call returns structured output. */
  schema?: object;
  /** Label used in logs, e.g. 'turn', 'intervention_candidates'. */
  label?: string;
}

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

export async function callModel<T = string>(req: ModelRequest): Promise<T> {
  if (process.env.MOCK_MODEL === '1') return mockModel(req) as T;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', req.system,
  ];
  if (req.schema) args.push('--json-schema', JSON.stringify(req.schema));
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });
  let parsed: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  console.log(`[model] ${req.label ?? 'call'} ${Date.now() - started}ms`);
  if (parsed.is_error) throw new Error(`model error: ${String(parsed.result).slice(0, 300)}`);
  if (req.schema) {
    if (parsed.structured_output !== undefined) return parsed.structured_output as T;
    try {
      return JSON.parse(String(parsed.result)) as T;
    } catch {
      throw new Error('model did not return valid JSON');
    }
  }
  return String(parsed.result ?? '').trim() as T;
}

/** Deterministic stand-in used by tests (MOCK_MODEL=1). */
function mockModel(req: ModelRequest): unknown {
  if (req.schema) {
    return { candidates: ['Mock candidate A', 'Mock candidate B', 'Mock candidate C'] };
  }
  return `Mock reply to: ${req.prompt.split('\n').filter(Boolean).slice(-1)[0]?.slice(0, 60) ?? ''}`;
}
