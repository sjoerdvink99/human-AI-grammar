// The single model-provider boundary. Every model step in the design goes through callModel().
// Default provider: the local Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel (or set MODEL_PROVIDER and add a branch).
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

export interface ModelCall<T> {
  role: string; // design actor, e.g. 'model_1', 'model_2', 'model_3' — used for logging/config
  system: string; // system prompt for this operation
  prompt: string; // user prompt built only from the preceding state
  schema: z.ZodType<T>; // validated output
  timeoutMs?: number;
}

// Neutral working directory so the CLI does not pick up project files or CLAUDE.md.
const WORKDIR = mkdtempSync(join(tmpdir(), 'concept-studio-'));

const MODEL_BY_ROLE: Record<string, string | undefined> = {
  model_1: process.env.MODEL_1,
  model_2: process.env.MODEL_2,
  model_3: process.env.MODEL_3,
};

export class ModelError extends Error {}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const jsonSchema = z.toJSONSchema(call.schema, { target: 'draft-7' });
  // Two attempts: generative output that fails validation is regenerated once.
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runClaude(call, JSON.stringify(jsonSchema));
      return call.schema.parse(raw);
    } catch (err) {
      lastError = err;
      console.warn(`[${call.role}] attempt ${attempt + 1} failed:`, (err as Error).message.slice(0, 300));
    }
  }
  throw new ModelError(`Model call (${call.role}) failed: ${(lastError as Error)?.message ?? lastError}`);
}

function runClaude(call: ModelCall<unknown>, schema: string): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--json-schema', schema, '--tools', '', '--system-prompt', call.system];
  const model = MODEL_BY_ROLE[call.role];
  if (model) args.push('--model', model);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: WORKDIR });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError('Model call timed out'));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new ModelError(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new ModelError(`claude error: ${envelope.result ?? 'unknown'}`));
        if (envelope.structured_output !== undefined) return resolve(envelope.structured_output);
        resolve(extractJson(String(envelope.result ?? '')));
      } catch (e) {
        reject(new ModelError(`Could not parse CLI output: ${(e as Error).message}`));
      }
    });
    child.stdin.end(call.prompt);
  });
}

/** Fallback when structured output is missing: take the first JSON object/array in the text. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON found in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
