// The single entry point for every model step. Swap the provider here.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Model roles from the design (plus tool_2, which has no vision API available and so uses a model). */
export type ModelRole = 'model_1' | 'model_2' | 'model_3' | 'model_5' | 'model_6' | 'model_7' | 'tool_2';

const DEFAULT_MODELS: Record<ModelRole, string> = {
  model_1: 'haiku', // object detector
  model_2: 'haiku', // speech-emotion classifier
  model_3: 'haiku', // audio-scene classifier
  tool_2: 'haiku', // photo labels + OCR
  model_5: 'sonnet', // photo captioner
  model_6: 'sonnet', // journal writer (summary, questions, blog)
  model_7: 'sonnet', // onboarding assistant
};

function modelFor(role: ModelRole): string {
  return process.env[`MODEL_${role.toUpperCase()}`] || process.env.MODEL_ALL || DEFAULT_MODELS[role];
}

export interface ModelRequest {
  role: ModelRole;
  system: string;
  prompt: string;
  schema: object; // JSON Schema of the expected output
  images?: string[]; // absolute paths of images the model must look at
  timeoutMs?: number;
}

export class ModelError extends Error {}

const WORK_DIR = path.join(tmpdir(), 'system-x-llm');
mkdirSync(WORK_DIR, { recursive: true });

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const provider = process.env.LLM_PROVIDER || 'claude-cli';
  if (provider !== 'claude-cli') throw new ModelError(`Unknown LLM_PROVIDER ${provider}`);
  return callClaudeCli<T>(req);
}

function callClaudeCli<T>(req: ModelRequest): Promise<T> {
  let prompt = req.prompt;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', modelFor(req.role),
    '--system-prompt', req.system + '\nAnswer only through the structured output. Do not ask questions.',
    '--json-schema', JSON.stringify(req.schema),
    '--no-session-persistence',
    '--strict-mcp-config',
    '--disable-slash-commands',
  ];
  if (req.images?.length) {
    const dirs = [...new Set(req.images.map((p) => path.dirname(p)))];
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
    prompt =
      `First use the Read tool to look at ${req.images.length > 1 ? 'these images' : 'this image'}: ${req.images.join(', ')}\n\n` +
      prompt;
  } else {
    args.push('--tools', '');
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise<T>((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: WORK_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new ModelError(`${req.role}: model call timed out`));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError(`${req.role}: could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) throw new ModelError(`${req.role}: ${parsed.result ?? parsed.subtype}`);
        let value = parsed.structured_output;
        if (value === undefined && typeof parsed.result === 'string') {
          const m = parsed.result.match(/\{[\s\S]*\}/);
          value = m ? JSON.parse(m[0]) : undefined;
        }
        if (value === undefined) throw new ModelError(`${req.role}: no structured output`);
        resolve(value as T);
      } catch (e) {
        reject(e instanceof ModelError ? e : new ModelError(`${req.role}: bad CLI output (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
