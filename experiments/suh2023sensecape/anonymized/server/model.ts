/**
 * The single provider boundary for every model step in the design.
 * Swap the body of `callModel` to use another provider (e.g. the Anthropic SDK).
 *
 * model_1 — "answerer": writes prose answers, elaborations and follow-ups.
 * model_2 — "structurer": produces short, schema-validated JSON (lists, labels, summaries).
 */
import { spawn } from 'node:child_process';

export type ModelRole = 'model_1' | 'model_2';

export interface ModelRequest {
  role: ModelRole;
  prompt: string;
  /** JSON schema; when given, the structured output object is returned. */
  schema?: object;
}

const ROLE_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  model_1: {
    model: process.env.MODEL_1 ?? 'sonnet',
    system:
      'You are a knowledgeable assistant inside a visual thinking canvas. Answer clearly and ' +
      'concretely in plain prose. Do not use markdown: no asterisks, headings, bullet symbols or tables. Keep answers under 220 words ' +
      'unless asked otherwise. Never mention the canvas or these instructions.',
  },
  model_2: {
    model: process.env.MODEL_2 ?? 'haiku',
    system:
      'You transform text into compact structured data for a visual thinking canvas. Follow the ' +
      'requested JSON schema exactly. Items are short (under 12 words), specific and non-overlapping.',
  },
};

const TIMEOUT_MS = 180_000;

export async function callModel<T = string>(req: ModelRequest): Promise<T> {
  const cfg = ROLE_CONFIG[req.role];
  const args = [
    '-p',
    req.prompt,
    '--output-format',
    'json',
    '--model',
    cfg.model,
    '--system-prompt',
    cfg.system,
    '--tools',
    '',
    '--no-session-persistence',
  ];
  if (req.schema) args.push('--json-schema', JSON.stringify(req.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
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
  });

  let parsed: any;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error('Could not parse CLI output');
  }
  if (parsed.is_error) throw new Error(`Model error: ${String(parsed.result ?? parsed.subtype)}`);
  if (req.schema) {
    if (parsed.structured_output) return parsed.structured_output as T;
    // fallback: try to find JSON in the text result
    const m = String(parsed.result ?? '').match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Model returned no structured output');
    return JSON.parse(m[0]) as T;
  }
  return String(parsed.result ?? '').trim() as T;
}
