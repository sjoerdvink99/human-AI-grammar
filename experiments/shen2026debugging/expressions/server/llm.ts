// The single model-provider boundary. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, re-implement this function; prompts and schemas stay in model.ts.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelImage {
  name: string;
  dataUrl: string;
}

export interface ModelCall {
  /** which model role is speaking (model_1, model_2) — selects the system prompt */
  system: string;
  prompt: string;
  /** JSON schema for structured output */
  schema: object;
  images?: ModelImage[];
  timeoutMs?: number;
}

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function run(args: string[], cwd: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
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
}

export async function callModel<T>(call: ModelCall): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    let prompt = call.prompt;
    const imagePaths: string[] = [];
    for (const [i, img] of (call.images ?? []).entries()) {
      const m = /^data:([^;]+);base64,(.*)$/s.exec(img.dataUrl);
      if (!m || !EXT[m[1]]) continue;
      const file = path.join(dir, `image_${i + 1}.${EXT[m[1]]}`);
      await writeFile(file, Buffer.from(m[2], 'base64'));
      imagePaths.push(file);
    }
    if (imagePaths.length) {
      prompt +=
        `\n\nImages are attached as files. Use the Read tool to view each of them before answering:\n` +
        imagePaths.map((p, i) => `- image ${i + 1} (${call.images![i].name}): ${p}`).join('\n');
    }
    const args = [
      '-p',
      prompt,
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(call.schema),
      '--system-prompt',
      call.system,
      '--no-session-persistence',
      '--tools',
      imagePaths.length ? 'Read' : '',
    ];
    if (imagePaths.length) args.push('--allowedTools', 'Read', '--add-dir', dir);
    if (process.env.SYSTEMX_MODEL) args.push('--model', process.env.SYSTEMX_MODEL);

    const raw = await run(args, dir, call.timeoutMs ?? 240_000);
    let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
    try {
      envelope = JSON.parse(raw);
    } catch {
      throw new Error(`could not parse CLI output: ${raw.slice(0, 300)}`);
    }
    if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 500)}`);
    if (envelope.structured_output !== undefined) return envelope.structured_output as T;
    // Fallback: parse JSON from the text result.
    const text = String(envelope.result ?? '');
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new Error(`model returned no JSON: ${text.slice(0, 300)}`);
    return JSON.parse(match[0]) as T;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
