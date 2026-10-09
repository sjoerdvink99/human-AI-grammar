// The single provider function for every model step. Swap the body to change providers.
import { spawn } from 'node:child_process';

export interface ModelCall {
  /** model role, e.g. "model_1"; used for logging and per-role configuration */
  role: string;
  system: string;
  prompt: string;
  /** absolute paths of images the model must look at */
  images?: string[];
  /** directory the images live in (granted to the CLI) */
  workDir?: string;
  timeoutMs?: number;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN ?? 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional override

/** Returns the model's final text. Throws on CLI errors or timeouts. */
export async function callModel(call: ModelCall): Promise<string> {
  const imageText = call.images?.length
    ? `\n\nUse the Read tool to view each of these image files before answering (they are video keyframes in time order, frame 0 first):\n${call.images.map((p, i) => `frame ${i}: ${p}`).join('\n')}\n`
    : '';
  const fullPrompt = `${call.prompt}${imageText}\n\nRespond with ONLY the JSON object, no prose and no code fences.`;
  const args = [
    '-p', fullPrompt,
    '--output-format', 'json',
    '--append-system-prompt', call.system,
    '--max-turns', String(4 + (call.images?.length ?? 0) * 2),
  ];
  if (call.images?.length) args.push('--allowedTools', 'Read');
  if (call.workDir) args.push('--add-dir', call.workDir);
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: call.workDir ?? process.cwd(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${call.role}: model call timed out`)); }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${call.role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  let parsed: { result?: string; is_error?: boolean; subtype?: string };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.role}: could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (parsed.is_error || typeof parsed.result !== 'string') {
    throw new Error(`${call.role}: model error (${parsed.subtype ?? 'unknown'}): ${String(parsed.result ?? '').slice(0, 300)}`);
  }
  console.log(`[llm] ${call.role} ok in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return parsed.result;
}

/** Pulls the first JSON object out of model text. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model output');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** Calls the model and validates; one retry with the validation error fed back. */
export async function callModelJson<T>(call: ModelCall, validate: (raw: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? call.prompt : `${call.prompt}\n\nYour previous answer was invalid: ${String((lastErr as Error)?.message ?? lastErr)}. Fix it.`;
    try {
      const text = await callModel({ ...call, prompt });
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      console.warn(`[llm] ${call.role} attempt ${attempt + 1} failed: ${(e as Error).message}`);
    }
  }
  throw lastErr;
}
