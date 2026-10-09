/**
 * The single model-provider boundary. Every model step in the design
 * (model_1 and model_2) goes through `callModel`. To swap providers,
 * replace the body of this function.
 *
 * Current provider: the locally installed Claude Code CLI
 * (`claude -p --output-format json`), started with CLAUDECODE removed
 * from the environment.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';

export type ModelRole = 'model_1' | 'model_2';

/** Distinct configurations for the two model roles in the design. */
export const MODEL_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  // model_1: conversational language model that answers prompts, explains, follows up.
  model_1: {
    model: process.env.MODEL_1 ?? 'sonnet',
    system:
      'You are a knowledgeable assistant inside a visual exploration canvas. ' +
      'Answer directly in plain prose. Use short paragraphs separated by blank lines. ' +
      'Write plain text only: no Markdown (no headings, bold, italics, bullet lists, tables, or code fences) unless the user asks for code. ' +
      'Keep answers focused: usually 2-5 paragraphs.',
  },
  // model_2: auxiliary language model producing structured abstractions and suggestions.
  model_2: {
    model: process.env.MODEL_2 ?? 'haiku',
    system:
      'You are a precise assistant that produces concise structured output for an information ' +
      'exploration tool. Follow the requested format exactly and return only the requested JSON.',
  },
};

export interface ModelCall {
  role: ModelRole;
  prompt: string;
  /** JSON schema for structured output. When given, the parsed object is returned. */
  schema?: object;
  timeoutMs?: number;
}

export async function callModel(call: ModelCall & { schema: object }): Promise<unknown>;
export async function callModel(call: ModelCall): Promise<string>;
export async function callModel(call: ModelCall): Promise<unknown> {
  const cfg = MODEL_CONFIG[call.role];
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', cfg.model,
    '--system-prompt', cfg.system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (call.schema) args.push('--json-schema', JSON.stringify(call.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    // Run from the temp dir so no project CLAUDE.md is picked up as context.
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, call.timeoutMs ?? 180_000);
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
    // Prompt goes via stdin to avoid argument-length limits.
    child.stdin.end(call.prompt);
  });

  let parsed: { result?: string; structured_output?: unknown; is_error?: boolean };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error('Could not parse CLI output');
  }
  if (parsed.is_error) throw new Error(`Model error: ${String(parsed.result).slice(0, 300)}`);

  if (call.schema) {
    if (parsed.structured_output !== undefined) return parsed.structured_output;
    // Fallback: parse JSON from the text result.
    const text = parsed.result ?? '';
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Model did not return JSON');
    return JSON.parse(m[0]);
  }
  return (parsed.result ?? '').trim();
}
