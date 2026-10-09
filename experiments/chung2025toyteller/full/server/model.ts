// The single provider boundary: every model step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ModelCall {
  /** Which design actor this call plays (model_1 … model_7); used for logging and per-role config. */
  role: string;
  system: string;
  prompt: string;
  model?: string;
  timeoutMs?: number;
}

export type Provider = (call: ModelCall) => Promise<string>;

// Run the CLI in an empty directory so no project CLAUDE.md or settings leak into prompts.
const SANDBOX = mkdtempSync(join(tmpdir(), 'systemx-'));

export const claudeCliProvider: Provider = (call) =>
  new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', call.model ?? process.env.CLAUDE_MODEL ?? 'haiku',
      '--tools', '',
      '--no-session-persistence',
      '--system-prompt', call.system,
    ];
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: SANDBOX });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${call.role}: model call timed out`));
    }, call.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${call.role}: ${parsed.result ?? 'model error'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${call.role}: CLI exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(call.prompt);
  });

let provider: Provider = claudeCliProvider;
export const setProvider = (p: Provider) => (provider = p);

export async function callModel(call: ModelCall): Promise<string> {
  const t0 = Date.now();
  const text = await provider(call);
  console.log(`[${call.role}] ${Date.now() - t0}ms`);
  return text;
}

/** Extract the first JSON object from model text (tolerates code fences and prose). */
export function parseJsonObject(text: string): Record<string, unknown> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('model did not return a JSON object');
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model and validate its JSON; retry once with the validation error appended. */
export async function callModelJson<T>(call: ModelCall, validate: (o: Record<string, unknown>) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? call.prompt : `${call.prompt}\n\nYour previous answer was invalid (${String(lastErr)}). Return only the JSON object.`;
    try {
      return validate(parseJsonObject(await callModel({ ...call, prompt })));
    } catch (e) {
      lastErr = e instanceof Error ? e.message : e;
    }
  }
  throw new Error(`${call.role}: invalid output after retry: ${String(lastErr)}`);
}
