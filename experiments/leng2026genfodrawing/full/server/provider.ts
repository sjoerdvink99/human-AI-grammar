// The single swap point for the model provider.
// Every model_2 / model_4 call goes through callModel(). The default provider is the
// locally installed Claude Code CLI (`claude -p --output-format json`), started with the
// CLAUDECODE environment variable removed. Images are written to a temp dir and the model
// opens them with its Read tool.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelImage {
  name: string; // file name hint, e.g. "found_object.png"
  dataUrl: string; // data:image/png;base64,...
}

export interface ModelRequest {
  /** Role label for logs, e.g. "model_2 generate associations". */
  op: string;
  system: string;
  prompt: string;
  /** JSON schema for structured output. */
  schema: object;
  images?: ModelImage[];
  timeoutMs?: number;
}

export class ModelError extends Error {}

export async function callModel<T>(req: ModelRequest): Promise<T> {
  return claudeCli<T>(req);
}

async function claudeCli<T>(req: ModelRequest): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'fod-'));
  try {
    let prompt = req.prompt;
    if (req.images?.length) {
      const paths: string[] = [];
      for (const img of req.images) {
        const m = /^data:image\/(png|jpeg|jpg|webp);base64,(.*)$/s.exec(img.dataUrl);
        if (!m) throw new ModelError(`Unsupported image data for ${img.name}`);
        const p = path.join(dir, img.name);
        await writeFile(p, Buffer.from(m[2], 'base64'));
        paths.push(p);
      }
      prompt =
        `First use the Read tool to look at these image file(s):\n${paths.map((p) => `- ${p}`).join('\n')}\n\n` +
        prompt;
    }

    const args = [
      '-p',
      prompt,
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(req.schema),
      '--append-system-prompt',
      req.system,
      '--safe-mode',
    ];
    if (req.images?.length) {
      args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', dir);
    } else {
      args.push('--tools', '');
    }
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

    const env = { ...process.env };
    delete env.CLAUDECODE;

    const started = Date.now();
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new ModelError(`${req.op}: timed out`));
      }, req.timeoutMs ?? 240_000);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(new ModelError(`${req.op}: could not start claude CLI (${e.message})`));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new ModelError(`${req.op}: claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
    });
    console.log(`[model] ${req.op} ${((Date.now() - started) / 1000).toFixed(1)}s`);

    let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
    try {
      envelope = JSON.parse(stdout);
    } catch {
      throw new ModelError(`${req.op}: CLI output was not JSON`);
    }
    if (envelope.is_error) throw new ModelError(`${req.op}: ${envelope.result ?? 'model error'}`);
    if (envelope.structured_output !== undefined && envelope.structured_output !== null) {
      return envelope.structured_output as T;
    }
    // Fallback: parse JSON from the text result.
    const text = envelope.result ?? '';
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) throw new ModelError(`${req.op}: no JSON in model result`);
    return JSON.parse(match[0]) as T;
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
