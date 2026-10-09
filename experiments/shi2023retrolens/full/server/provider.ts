/**
 * The single seam through which every `[model …]` step of the design reaches a model.
 *
 * No API key is available in this environment, so the provider shells out to the locally installed
 * Claude Code CLI (`claude -p --output-format json`). `CLAUDECODE` is removed from the child's
 * environment so the CLI does not think it is nested inside another Claude Code session.
 *
 * Swap providers by replacing `callModel` only; nothing else in the server knows how the model is
 * reached.
 */
import { spawn } from 'node:child_process';

export interface ModelRequest {
  /** System prompt: the model's role for this transformation. */
  system: string;
  /** User prompt, built only from the representations in the preceding state. */
  prompt: string;
  /** Optional model name override. */
  model?: string;
  timeoutMs?: number;
}

export interface ModelResponse {
  text: string;
  costUsd?: number;
  durationMs?: number;
  model: string;
}

export class ModelError extends Error {}

const DEFAULT_MODEL = process.env.SYSTEMX_MODEL ?? 'sonnet';
const DEFAULT_TIMEOUT = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS ?? 240_000);
const CLI = process.env.SYSTEMX_CLAUDE_BIN ?? 'claude';

export async function callModel(request: ModelRequest): Promise<ModelResponse> {
  const model = request.model ?? DEFAULT_MODEL;
  const args = [
    '-p',
    request.prompt,
    '--output-format',
    'json',
    '--model',
    model,
    '--append-system-prompt',
    request.system,
    '--allowed-tools',
    '',
  ];

  const env = { ...process.env };
  delete env.CLAUDECODE;
  delete env.CLAUDE_CODE_SSE_PORT;

  const raw = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLI, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError(`model call timed out after ${request.timeoutMs ?? DEFAULT_TIMEOUT}ms`));
    }, request.timeoutMs ?? DEFAULT_TIMEOUT);

    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(new ModelError(`could not start ${CLI}: ${err.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        reject(new ModelError(`${CLI} exited with code ${code}: ${stderr.trim() || stdout.trim()}`));
        return;
      }
      resolve(stdout);
    });
  });

  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new ModelError(`could not parse CLI output as JSON: ${raw.slice(0, 400)}`);
  }
  if (parsed.is_error) {
    throw new ModelError(`model reported an error: ${parsed.result ?? parsed.subtype}`);
  }
  if (typeof parsed.result !== 'string') {
    throw new ModelError('CLI output had no result text');
  }
  return {
    text: parsed.result,
    costUsd: parsed.total_cost_usd,
    durationMs: parsed.duration_ms,
    model,
  };
}

/** Pull the first JSON object or array out of a model response, tolerating code fences. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  const start = body.search(/[[{]/);
  if (start === -1) throw new ModelError(`no JSON found in model response: ${text.slice(0, 300)}`);
  const opening = body[start];
  const closing = opening === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === opening) depth += 1;
    else if (ch === closing) {
      depth -= 1;
      if (depth === 0) {
        const slice = body.slice(start, i + 1);
        try {
          return JSON.parse(slice);
        } catch (err) {
          throw new ModelError(`model returned malformed JSON: ${(err as Error).message}`);
        }
      }
    }
  }
  throw new ModelError('model returned truncated JSON');
}
