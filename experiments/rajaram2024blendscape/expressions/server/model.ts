// The single provider boundary for every model step in the design.
// Swap the body of `callModel` to use another provider (Anthropic API, a diffusion
// service for image steps, ...). Everything else talks to models only through here.
import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

export interface ModelRequest {
  /** Which design operation this call implements, e.g. "model_1 expand" (for logs). */
  role: string;
  prompt: string;
  /** Images the model must look at, as data URLs, keyed by file name (e.g. "scene.png"). */
  images?: Record<string, string>;
  timeoutMs?: number;
}

const MODEL = process.env.CLAUDE_MODEL ?? 'sonnet';

export async function callModel(req: ModelRequest): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'systemx-'));
  try {
    let prompt = req.prompt;
    const names = Object.keys(req.images ?? {});
    if (names.length) {
      for (const name of names) {
        const b64 = req.images![name].replace(/^data:image\/\w+;base64,/, '');
        await writeFile(path.join(dir, name), Buffer.from(b64, 'base64'));
      }
      prompt =
        `First use the Read tool to look at these image files: ${names
          .map((n) => path.join(dir, n))
          .join(', ')}.\n\n` + prompt;
    }
    const started = Date.now();
    const out = await runClaude(prompt, dir, names.length > 0, req.timeoutMs ?? 300_000);
    console.log(`[model] ${req.role} done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return out;
  } finally {
    rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

function runClaude(prompt: string, cwd: string, allowRead: boolean, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', MODEL];
    if (allowRead) args.push('--allowedTools', 'Read', '--add-dir', cwd);
    const child = spawn('claude', args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${timeoutMs / 1000}s`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout);
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${stderr || stdout.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
