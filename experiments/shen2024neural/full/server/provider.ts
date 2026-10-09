// The single swappable model provider. Every model step (model_1 … model_9) goes through callModel().
// The current implementation shells out to the locally installed Claude Code CLI:
//   claude -p --output-format json   (with CLAUDECODE removed from the environment)
// Images are written to a temporary directory and read by the CLI's Read tool.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelImage {
  name: string; // file name, e.g. "canvas_render.png"
  dataUrl: string; // data:image/png;base64,...
  caption: string; // what the image is, put in the prompt next to its path
}

export interface ModelCall {
  role: string; // design actor, e.g. "model_1" — used for logging only
  system: string;
  prompt: string;
  images?: ModelImage[];
  jsonSchema?: object; // structured output when set
}

export interface ModelResult {
  text: string;
  structured?: unknown;
  costUsd?: number;
  durationMs: number;
}

const MAX_PARALLEL = Number(process.env.MODEL_PARALLEL ?? 3);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 8 * 60 * 1000);
let running = 0;
const queue: (() => void)[] = [];

async function acquire() {
  if (running < MAX_PARALLEL) {
    running++;
    return;
  }
  await new Promise<void>((r) => queue.push(r));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function callModel(call: ModelCall): Promise<ModelResult> {
  await acquire();
  const started = Date.now();
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    let prompt = call.prompt;
    if (call.images?.length) {
      const lines: string[] = [];
      for (const img of call.images) {
        const b64 = img.dataUrl.replace(/^data:[^;]+;base64,/, '');
        const p = path.join(dir, img.name);
        await writeFile(p, Buffer.from(b64, 'base64'));
        lines.push(`- ${p} — ${img.caption}`);
      }
      prompt =
        `Input images (use the Read tool to look at each one before answering):\n${lines.join('\n')}\n\n` + prompt;
    }
    const args = [
      '-p',
      '--output-format',
      'json',
      '--no-session-persistence',
      '--system-prompt',
      call.system,
      '--tools',
      call.images?.length ? 'Read' : '',
    ];
    if (call.images?.length) args.push('--allowedTools', 'Read');
    if (call.jsonSchema) args.push('--json-schema', JSON.stringify(call.jsonSchema));
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

    const env = { ...process.env };
    delete env.CLAUDECODE;

    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: dir, env });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`${call.role}: model call timed out`));
      }, TIMEOUT_MS);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
      child.stdin.end(prompt);
    });

    let parsed: any;
    try {
      parsed = JSON.parse(stdout);
    } catch {
      throw new Error(`${call.role}: could not parse CLI output: ${stdout.slice(0, 300)}`);
    }
    if (parsed.is_error) throw new Error(`${call.role}: ${String(parsed.result ?? 'model error').slice(0, 500)}`);
    const durationMs = Date.now() - started;
    console.log(`[model] ${call.role} done in ${(durationMs / 1000).toFixed(1)}s ($${(parsed.total_cost_usd ?? 0).toFixed(3)})`);
    return {
      text: String(parsed.result ?? ''),
      structured: parsed.structured_output,
      costUsd: parsed.total_cost_usd,
      durationMs,
    };
  } finally {
    release();
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Parse JSON from a model result: structured output first, otherwise the first {...} block in the text. */
export function resultJson<T>(r: ModelResult): T {
  if (r.structured && typeof r.structured === 'object') return r.structured as T;
  const t = r.text.replace(/```(?:json)?/g, '');
  const s = t.indexOf('{');
  const e = t.lastIndexOf('}');
  if (s < 0 || e < s) throw new Error('model did not return JSON');
  return JSON.parse(t.slice(s, e + 1)) as T;
}
