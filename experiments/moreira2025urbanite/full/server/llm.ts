// The single model-provider function. Every model step in the design goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel() — callers only depend on its signature.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  /** short name of the design operation, for logs (e.g. "P1 model expand") */
  op: string;
  system: string;
  prompt: string;
  /** JSON Schema the response must satisfy */
  schema: Record<string, unknown>;
  timeoutMs?: number;
}

export class ModelError extends Error {}

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional override, e.g. "sonnet"

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const started = Date.now();
  const args = [
    '-p',
    '--output-format',
    'json',
    '--tools',
    '',
    '--system-prompt',
    req.system,
    '--json-schema',
    JSON.stringify(req.schema),
  ];
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const raw = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError(`${req.op}: model call timed out`));
    }, req.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError(`${req.op}: could not start claude CLI (${e.message})`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`${req.op}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.write(req.prompt);
    child.stdin.end();
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(raw);
  } catch {
    throw new ModelError(`${req.op}: unparseable CLI output: ${raw.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new ModelError(`${req.op}: ${envelope.result ?? 'model error'}`);
  let value = envelope.structured_output;
  if (value === undefined && typeof envelope.result === 'string') {
    value = parseJsonLoose(envelope.result);
  }
  if (value === undefined || value === null) throw new ModelError(`${req.op}: model returned no structured output`);
  console.log(`[model] ${req.op} ${Date.now() - started}ms`);
  return value as T;
}

function parseJsonLoose(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) return undefined;
  try {
    return JSON.parse(body.slice(start));
  } catch {
    return undefined;
  }
}
