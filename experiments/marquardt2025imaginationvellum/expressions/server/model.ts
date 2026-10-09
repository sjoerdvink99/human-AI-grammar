// The single model gateway. Every model step in the design goes through callModel().
// Swap the provider by replacing the body of callModel (e.g. with the Anthropic SDK).
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Distinct model roles from the design: model_1 sketcher, model_2 prompt expander, model_3 sketch analyst. */
export type ModelRole = 'model_1' | 'model_2' | 'model_3';

const MODEL_FOR_ROLE: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet',
  model_2: process.env.MODEL_2 ?? 'haiku',
  model_3: process.env.MODEL_3 ?? 'haiku',
};

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);
// Run the CLI in an empty directory so no project CLAUDE.md or settings leak into prompts.
const SANDBOX_DIR = mkdtempSync(join(tmpdir(), 'system-x-'));

let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

export interface ModelCall { role: ModelRole; system: string; prompt: string }

export async function callModel({ role, system, prompt }: ModelCall): Promise<string> {
  await acquire();
  try {
    return await runClaudeCli(MODEL_FOR_ROLE[role], system, prompt);
  } finally {
    release();
  }
}

function runClaudeCli(model: string, system: string, prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', '--output-format', 'json', '--model', model,
    '--system-prompt', system,
    '--tools', '', '--no-session-persistence', '--setting-sources', '',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: SANDBOX_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
