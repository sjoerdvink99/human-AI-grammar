// The single provider boundary. Every model step in the design calls callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap this file to change provider.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface ModelCall {
  /** Design role, e.g. "model_1 extract" — logged for traceability. */
  role: string;
  prompt: string;
  /** CLI model alias; defaults to MODEL_MAIN env or the CLI default. */
  model?: string;
  /** Absolute paths of raster images the model must look at (read with the CLI's Read tool). */
  imagePaths?: string[];
  timeoutMs?: number;
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
let running = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (running < MAX_CONCURRENT) { running++; return; }
  await new Promise<void>((r) => queue.push(r));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

const scratch = mkdtempSync(join(tmpdir(), 'kansei-llm-'));

export async function callModel(call: ModelCall): Promise<string> {
  await acquire();
  const started = Date.now();
  try {
    const args = ['-p', '--output-format', 'json'];
    const model = call.model ?? process.env.MODEL_MAIN;
    if (model) args.push('--model', model);
    let prompt = call.prompt;
    if (call.imagePaths?.length) {
      args.push('--allowedTools', 'Read');
      for (const p of new Set(call.imagePaths.map((p) => p.replace(/\/[^/]+$/, '')))) args.push('--add-dir', p);
      prompt += `\n\nUse the Read tool to look at these image files before answering:\n${call.imagePaths.join('\n')}`;
    } else {
      args.push('--disallowedTools', 'Bash,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,Task');
    }
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const out = await new Promise<string>((resolve, reject) => {
      const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: scratch });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${call.role}: model call timed out`)); }, call.timeoutMs ?? 240_000);
      child.stdout.on('data', (d) => (stdout += d));
      child.stderr.on('data', (d) => (stderr += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !stdout) return reject(new Error(`${call.role}: claude exited ${code}: ${stderr.slice(0, 500)}`));
        resolve(stdout);
      });
      child.stdin.end(prompt);
    });
    let parsed: { result?: string; is_error?: boolean };
    try { parsed = JSON.parse(out); } catch { throw new Error(`${call.role}: unparseable CLI output: ${out.slice(0, 300)}`); }
    if (parsed.is_error || typeof parsed.result !== 'string') throw new Error(`${call.role}: model error: ${String(parsed.result).slice(0, 300)}`);
    console.log(`[model] ${call.role} ${((Date.now() - started) / 1000).toFixed(1)}s`);
    return parsed.result;
  } finally {
    release();
  }
}

/** Extracts the first JSON value from a model reply (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model reply');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Calls the model expecting JSON; validates with `check` and retries once on failure. */
export async function callModelJson<T>(call: ModelCall, check: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel(attempt === 0 ? call : { ...call, prompt: call.prompt + '\n\nIMPORTANT: reply with valid JSON only, no prose.' });
    try {
      return check(extractJson(text));
    } catch (e) {
      lastErr = e;
      console.warn(`[model] ${call.role} invalid output (attempt ${attempt + 1}):`, (e as Error).message);
    }
  }
  throw new Error(`${call.role}: invalid model output: ${(lastErr as Error)?.message}`);
}
