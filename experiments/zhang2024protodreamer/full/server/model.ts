// The single provider boundary. Every model step (model_1, model_2, model_3) calls callModel().
// To use real diffusion endpoints instead, replace this function (or the per-role functions in models.ts).
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelImage {
  /** file name the prompt refers to, e.g. "captured_image.png" */
  name: string;
  png: Buffer;
}

export interface ModelCall {
  /** grammar actor, used for logging: model_1 | model_2 | model_3 */
  role: string;
  system: string;
  /** user prompt; use {{dir}} to refer to the directory the images were written to */
  prompt: string;
  images?: ModelImage[];
  /** JSON schema for the structured output */
  schema: object;
  timeoutMs?: number;
}

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';

export async function callModel<T>(call: ModelCall): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    for (const img of call.images ?? []) await writeFile(path.join(dir, img.name), img.png);
    const prompt = call.prompt.replaceAll('{{dir}}', dir);
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', MODEL,
      '--system-prompt', call.system,
      '--json-schema', JSON.stringify(call.schema),
      '--tools', 'Read',
      '--allowedTools', 'Read',
      '--add-dir', dir,
      '--no-session-persistence',
      '--strict-mcp-config',
    ];
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const started = Date.now();
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn(CLAUDE_BIN, args, { cwd: dir, env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGTERM');
        reject(new Error(`${call.role} timed out`));
      }, call.timeoutMs ?? 300_000);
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
      child.stdin.end(prompt);
    });
    const envelope = JSON.parse(stdout);
    console.log(`[${call.role}] ${((Date.now() - started) / 1000).toFixed(1)}s cost=$${envelope.total_cost_usd?.toFixed?.(3)}`);
    if (envelope.is_error) throw new Error(`${call.role} failed: ${envelope.result ?? envelope.subtype}`);
    if (envelope.structured_output) return envelope.structured_output as T;
    // Fall back to parsing JSON from the text result.
    const text: string = envelope.result ?? '';
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error(`${call.role} returned no JSON`);
    return JSON.parse(m[0]) as T;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
