// The single provider boundary for every model step (model_1 generate, model_2 evaluate/extract).
// Swap the body of `callModel` to use another provider; nothing else in the app talks to a model.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCall {
  model: string; // 'haiku' | 'sonnet' | 'opus' (Claude Code CLI aliases)
  prompt: string;
  system?: string;
}

export interface ModelResult {
  text: string;
  costUsd?: number;
}

const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_MODEL_CALLS ?? 4);
let active = 0;
const queue: (() => void)[] = [];

async function acquire() {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

export async function callModel(call: ModelCall): Promise<ModelResult> {
  await acquire();
  try {
    return await callClaudeCli(call);
  } finally {
    release();
  }
}

function callClaudeCli({ model, prompt, system }: ModelCall): Promise<ModelResult> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format',
    'json',
    '--model',
    model,
    '--tools',
    '',
    '--system-prompt',
    system ?? 'You are a helpful assistant. Answer the user message directly.',
  ];
  return new Promise((resolve, reject) => {
    // Run from the temp dir so the CLI does not pick up this project's files as context.
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out after 180s'));
    }, 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const json = JSON.parse(out);
        if (json.is_error) return reject(new Error(String(json.result ?? 'Model error')));
        resolve({ text: String(json.result ?? ''), costUsd: json.total_cost_usd });
      } catch {
        reject(new Error(`claude CLI exited with ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}
