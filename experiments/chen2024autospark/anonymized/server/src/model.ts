// The single model-provider boundary. Every model step (model_1..model_6) goes
// through callModel(). To swap providers, replace the body of this function.
import { spawn } from 'node:child_process';
import { z } from 'zod';

export interface ModelCall<T> {
  /** Which design actor this call implements, e.g. "model_3 expand". Used for logs. */
  role: string;
  system: string;
  prompt: string;
  /** JSON schema passed to the provider for structured output. */
  jsonSchema: object;
  /** Zod schema used to validate the provider output. */
  validate: z.ZodType<T>;
  /** Absolute paths of image files the model must look at. */
  imagePaths?: string[];
  timeoutMs?: number;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional override

export class ModelError extends Error {}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  let prompt = call.prompt;
  const args = ['-p', '--output-format', 'json', '--no-session-persistence', '--json-schema', JSON.stringify(call.jsonSchema), '--system-prompt', call.system];
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);
  if (call.imagePaths?.length) {
    // Vision: let the CLI read the image files with its Read tool, nothing else.
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--max-turns', String(call.imagePaths.length + 4));
    const dirs = [...new Set(call.imagePaths.map((p) => p.slice(0, p.lastIndexOf('/'))))];
    args.push('--add-dir', ...dirs);
    prompt += `\n\nImages (read each with the Read tool before answering, in this order):\n${call.imagePaths.map((p, i) => `${i + 1}. ${p}`).join('\n')}`;
  } else {
    args.push('--tools', '');
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError(`${call.role}: timed out`));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError(`${call.role}: could not start claude CLI (${e.message})`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    // Prompt goes through stdin so long prompts are not limited by argv size.
    child.stdin.end(prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ModelError(`${call.role}: unparseable CLI output`);
  }
  if (envelope.is_error) throw new ModelError(`${call.role}: ${envelope.result ?? 'model error'}`);

  let data = envelope.structured_output;
  if (data === undefined && envelope.result) data = extractJson(envelope.result);
  const parsed = call.validate.safeParse(data);
  if (!parsed.success) throw new ModelError(`${call.role}: output failed validation: ${parsed.error.message.slice(0, 400)}`);
  console.log(`[model] ${call.role} ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return parsed.data;
}

function extractJson(text: string): unknown {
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
