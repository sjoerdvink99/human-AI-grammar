// model_1: the single swap point for the text-generation provider.
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Images are passed as files the CLI may Read.

import { spawn } from 'node:child_process';

export interface ModelCall {
  prompt: string;
  /** Directory containing the image files referenced in the prompt. */
  imageDir?: string;
  timeoutMs?: number;
}

export interface ModelResult {
  text: string;
  model: string;
}

export async function callModel(call: ModelCall): Promise<ModelResult> {
  const provider = process.env.MODEL_PROVIDER ?? 'claude-cli';
  if (provider === 'claude-cli') return callClaudeCli(call);
  if (provider === 'mock') return { text: mockText(call.prompt), model: 'mock' };
  throw new Error(`unknown MODEL_PROVIDER ${provider}`);
}

function callClaudeCli({ prompt, imageDir, timeoutMs = 180_000 }: ModelCall): Promise<ModelResult> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--allowedTools', 'Read'];
  if (imageDir) args.push('--add-dir', imageDir);
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: imageDir ?? process.cwd() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, timeoutMs);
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
        if (json.is_error) return reject(new Error(`claude error: ${json.result ?? json.subtype}`));
        const model = Object.keys(json.modelUsage ?? {})[0] ?? 'claude';
        resolve({ text: String(json.result ?? ''), model });
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

function mockText(prompt: string): string {
  if (prompt.includes('one open question')) return 'What does the place you looked at most remind you of?';
  if (prompt.includes('follow-up question')) return 'That sounds lovely. Who was with you that day?';
  if (prompt.includes('Close the conversation')) return 'Thank you for sharing that memory. Let us move on to the next photo.';
  return 'You seemed most drawn to the center of the photo, where your eyes kept returning.';
}
