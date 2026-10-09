// The single swap point for every model step. All model roles (model_1 … model_5) call callModel().
// Provider: local Claude Code CLI (`claude -p --output-format json --json-schema …`), started with
// CLAUDECODE removed from the environment. Replace `claudeCli` to use another provider.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type ModelRole = 'model_1' | 'model_2' | 'model_3' | 'model_4' | 'model_5';

export interface ModelImage { name: string; dataUrl: string }

export interface ModelRequest {
  role: ModelRole;
  system: string;
  prompt: string;
  schema: object;
  /** Images are written to a temp dir; the prompt refers to them as ./<name>. */
  images?: ModelImage[];
}

/** Per-role model configuration (distinct roles may use distinct models). */
const ROLE_MODEL: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet', // segmentation (vision → polygon)
  model_2: process.env.MODEL_2 ?? 'sonnet', // language model for ideation / layout / prompts
  model_3: process.env.MODEL_3 ?? 'haiku', // "embedding" model
  model_4: process.env.MODEL_4 ?? 'sonnet', // image generator (SVG)
  model_5: process.env.MODEL_5 ?? 'sonnet', // image → pencil sketch (SVG)
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 420_000);

export async function callModel<T>(req: ModelRequest): Promise<T> {
  return claudeCli<T>(req);
}

async function claudeCli<T>(req: ModelRequest): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    for (const img of req.images ?? []) {
      const m = /^data:([^;]+);base64,(.*)$/s.exec(img.dataUrl);
      if (!m) throw new Error(`image ${img.name} is not a base64 data URL`);
      await writeFile(path.join(dir, img.name), Buffer.from(m[2], 'base64'));
    }
    const args = [
      '-p',
      '--output-format', 'json',
      '--no-session-persistence',
      '--model', ROLE_MODEL[req.role],
      '--system-prompt', req.system,
      '--json-schema', JSON.stringify(req.schema),
    ];
    if (req.images?.length) args.push('--allowedTools', 'Read');
    else args.push('--disallowedTools', 'Bash', 'Read', 'Edit', 'Write', 'WebFetch', 'WebSearch', 'Glob', 'Grep');

    const env = { ...process.env };
    delete env.CLAUDECODE;

    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn('claude', args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${req.role} timed out`)); }, TIMEOUT_MS);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
      child.stdin.end(req.prompt);
    });

    const parsed = JSON.parse(stdout);
    if (parsed.is_error) throw new Error(`${req.role} error: ${parsed.result ?? parsed.subtype}`);
    if (parsed.structured_output !== undefined) return parsed.structured_output as T;
    // Fallback: try to parse the text result as JSON.
    const text: string = parsed.result ?? '';
    const jsonMatch = /\{[\s\S]*\}/.exec(text);
    if (!jsonMatch) throw new Error(`${req.role} returned no structured output`);
    return JSON.parse(jsonMatch[0]) as T;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Call a model and validate; on validation failure retry once with the error appended to the prompt. */
export async function callValidated<R, T>(req: ModelRequest, validate: (raw: R) => T, retries = 1): Promise<T> {
  let lastErr: unknown;
  let prompt = req.prompt;
  for (let i = 0; i <= retries; i++) {
    try {
      const raw = await callModel<R>({ ...req, prompt });
      return validate(raw);
    } catch (e) {
      lastErr = e;
      prompt = `${req.prompt}\n\nYour previous answer was rejected: ${(e as Error).message}. Fix this.`;
    }
  }
  throw lastErr;
}
