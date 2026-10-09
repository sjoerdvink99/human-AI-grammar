// The single provider boundary. Every model step (model_1 … model_5) calls callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap this function to change provider.
import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelImage {
  name: string; // file name, e.g. "front.png"
  data: Buffer;
}

export interface ModelCall {
  /** Which design actor this call realises, for logging (e.g. "model_2 extract"). */
  role: string;
  system: string;
  prompt: string;
  /** JSON schema for structured output; the result is validated by the CLI against it. */
  schema: object;
  images?: ModelImage[];
  timeoutMs?: number;
}

export class ModelError extends Error {}

export async function callModel<T>(call: ModelCall): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  const started = Date.now();
  try {
    let prompt = call.prompt;
    const hasImages = !!call.images?.length;
    if (hasImages) {
      const lines: string[] = [];
      for (const img of call.images!) {
        const p = path.join(dir, img.name);
        await writeFile(p, img.data);
        lines.push(`- ${img.name}: ${p}`);
      }
      prompt =
        `Image files (open EVERY one with the Read tool and look at it before answering):\n${lines.join('\n')}\n\n` + prompt;
    }
    const args = [
      '-p',
      prompt,
      '--output-format',
      'json',
      '--json-schema',
      JSON.stringify(call.schema),
      '--append-system-prompt',
      call.system,
      '--tools',
      hasImages ? 'Read' : '',
    ];
    if (hasImages) args.push('--allowedTools', 'Read', '--add-dir', dir);
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

    const env = { ...process.env };
    delete env.CLAUDECODE;

    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new ModelError(`${call.role}: timed out`));
      }, call.timeoutMs ?? 300_000);
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(new ModelError(`${call.role}: could not start claude CLI (${e.message})`));
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new ModelError(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
    });

    let envelope: { is_error?: boolean; result?: string; structured_output?: unknown; subtype?: string };
    try {
      envelope = JSON.parse(stdout);
    } catch {
      throw new ModelError(`${call.role}: unparseable CLI output: ${stdout.slice(0, 300)}`);
    }
    if (envelope.is_error) throw new ModelError(`${call.role}: ${envelope.subtype ?? 'error'}: ${String(envelope.result).slice(0, 300)}`);
    let output = envelope.structured_output;
    if (output === undefined && envelope.result) {
      try {
        output = JSON.parse(envelope.result);
      } catch {
        throw new ModelError(`${call.role}: no structured output`);
      }
    }
    console.log(`[model] ${call.role} ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return output as T;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
