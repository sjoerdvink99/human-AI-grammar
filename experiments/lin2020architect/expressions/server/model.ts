// The single model-provider boundary. Every model step (model_1 assign, model_2 extract)
// goes through callModel(). Swap the body of callModel to change provider.
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const TMP_DIR = path.resolve(process.cwd(), '.tmp');
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 120_000);

export interface ModelImage {
  dataUrl: string; // data:image/jpeg;base64,...
  name: string;
}

/**
 * Call the model with a text prompt and optional images, returning the text reply.
 * Implementation: local Claude Code CLI, `claude -p --output-format json`, with CLAUDECODE removed
 * from the environment. Images are written to a temp directory and read via the CLI's Read tool.
 */
export async function callModel(prompt: string, images: ModelImage[] = []): Promise<string> {
  const runDir = path.join(TMP_DIR, randomUUID());
  await mkdir(runDir, { recursive: true });
  try {
    const paths: string[] = [];
    for (const img of images) {
      const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.*)$/s.exec(img.dataUrl);
      if (!m) throw new Error(`image ${img.name} is not a base64 data URL`);
      const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
      const p = path.join(runDir, `${img.name}.${ext}`);
      await writeFile(p, Buffer.from(m[2], 'base64'));
      paths.push(p);
    }
    const fullPrompt = paths.length
      ? `${prompt}\n\nUse the Read tool to view these image files first:\n${paths.map((p) => `- ${p}`).join('\n')}`
      : prompt;

    const args = ['-p', fullPrompt, '--output-format', 'json', '--allowedTools', 'Read'];
    if (process.env.MODEL_NAME) args.push('--model', process.env.MODEL_NAME);
    const env = { ...process.env };
    delete env.CLAUDECODE;

    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn('claude', args, { cwd: runDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('model call timed out'));
      }, TIMEOUT_MS);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
        else resolve(out);
      });
    });
    const envelope = JSON.parse(stdout) as { result?: string; is_error?: boolean };
    if (envelope.is_error || typeof envelope.result !== 'string') {
      throw new Error(`model error: ${String(envelope.result ?? 'no result')}`.slice(0, 500));
    }
    return envelope.result;
  } finally {
    await rm(runDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Extract the first JSON object from a model reply. */
export function parseJsonObject(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}
