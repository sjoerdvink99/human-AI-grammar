// The single provider boundary. Every model step (model_1, model_2, model_3) calls callModel().
// Today it shells out to the locally installed Claude Code CLI; swap this function to change provider.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export type ModelRole = 'model_1' | 'model_2' | 'model_3';

export interface ModelCall {
  role: ModelRole;
  system: string;
  prompt: string;
  /** PNG data URLs the model may look at. */
  images?: { name: string; dataUrl: string }[];
}

const MODEL_FOR_ROLE: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet', // stands in for the diffusion model (renders SVG sketches)
  model_2: process.env.MODEL_2 ?? 'haiku', // large language model
  model_3: process.env.MODEL_3 ?? 'sonnet', // vision-language model
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);

let running = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (running < MAX_CONCURRENT) {
    running++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function callModel(call: ModelCall): Promise<string> {
  await acquire();
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    let prompt = call.prompt;
    const hasImages = !!call.images?.length;
    if (hasImages) {
      const lines: string[] = [];
      for (const img of call.images!) {
        const m = /^data:image\/png;base64,(.+)$/.exec(img.dataUrl);
        if (!m) throw new Error(`image ${img.name} is not a PNG data URL`);
        const file = path.join(dir, `${img.name}.png`);
        await writeFile(file, Buffer.from(m[1], 'base64'));
        lines.push(`- ${img.name}: ${file}`);
      }
      prompt =
        `Use the Read tool to look at these image files before answering:\n${lines.join('\n')}\n\n` + prompt;
    }

    const args = [
      '-p',
      prompt,
      '--output-format',
      'json',
      '--model',
      MODEL_FOR_ROLE[call.role],
      '--system-prompt',
      call.system,
      '--no-session-persistence',
      '--strict-mcp-config',
      '--tools',
      hasImages ? 'Read' : '',
    ];
    if (hasImages) args.push('--allowedTools', 'Read', '--add-dir', dir);

    const env = { ...process.env };
    delete env.CLAUDECODE;

    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn('claude', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`${call.role} timed out after ${TIMEOUT_MS} ms`));
      }, TIMEOUT_MS);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
    });

    let parsed: { result?: string; is_error?: boolean };
    try {
      parsed = JSON.parse(stdout);
    } catch {
      throw new Error(`could not parse CLI output: ${stdout.slice(0, 300)}`);
    }
    if (parsed.is_error || typeof parsed.result !== 'string') {
      throw new Error(`model error: ${String(parsed.result ?? 'no result').slice(0, 300)}`);
    }
    return parsed.result;
  } finally {
    release();
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
