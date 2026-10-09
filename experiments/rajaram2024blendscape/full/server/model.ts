// The single provider boundary. Every model step (model_1 … model_5) goes through callModel().
// Implementation: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Images are written to a temp
// directory and the model is allowed to use only the Read tool to look at them.
// To swap providers, reimplement this function with the same signature.

import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export interface ModelImage { name: string; dataUrl: string }
export interface ModelCall {
  role: string; // which design actor this call plays (model_1 … model_5), for logging
  system: string;
  prompt: string;
  images?: ModelImage[];
  timeoutMs?: number;
}

const TMP_ROOT = resolve(process.cwd(), '.tmp');
const MODEL = process.env.CLAUDE_MODEL || 'sonnet';

export async function callModel(call: ModelCall): Promise<string> {
  mkdirSync(TMP_ROOT, { recursive: true });
  const dir = mkdtempSync(join(TMP_ROOT, 'call-'));
  try {
    let prompt = call.prompt;
    if (call.images?.length) {
      const lines: string[] = [];
      for (const img of call.images) {
        const m = /^data:image\/(png|jpeg|webp);base64,(.*)$/s.exec(img.dataUrl);
        if (!m) throw new Error(`image ${img.name} is not a base64 data URL`);
        const file = join(dir, `${img.name}-${randomUUID().slice(0, 6)}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`);
        writeFileSync(file, Buffer.from(m[2], 'base64'));
        lines.push(`- ${img.name}: ${file}`);
      }
      prompt = `First use the Read tool to look at these images:\n${lines.join('\n')}\n\n${prompt}`;
    }
    const args = [
      '-p', prompt,
      '--output-format', 'json',
      '--model', MODEL,
      '--system-prompt', call.system,
      '--tools', call.images?.length ? 'Read' : '',
      '--allowedTools', 'Read',
      '--no-session-persistence',
      '--setting-sources', '',
      '--strict-mcp-config',
    ];
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const started = Date.now();
    const stdout = await new Promise<string>((res, rej) => {
      const child = spawn('claude', args, { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); rej(new Error(`${call.role} timed out`)); }, call.timeoutMs ?? 240_000);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => { clearTimeout(timer); rej(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) rej(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else res(out);
      });
    });
    const parsed = JSON.parse(stdout);
    if (parsed.is_error) throw new Error(`${call.role} error: ${parsed.result ?? parsed.subtype}`);
    console.log(`[${call.role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return String(parsed.result ?? '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Pull the first JSON object out of a model reply. */
export function extractJson<T>(text: string): T {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Pull the first <svg>…</svg> out of a model reply. */
export function extractSvg(text: string): string {
  const m = /<svg[\s\S]*<\/svg>/i.exec(text);
  if (!m) throw new Error('model reply contained no SVG');
  return m[0];
}
