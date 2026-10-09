// The single place where model calls happen. Swap the provider here.
//
// callModel()  — all language/vision model steps (model_2 … model_5) go through this.
//                Default provider: the local Claude Code CLI (`claude -p --output-format json`).
// transcribe() — model_1 (audio → transcript). The Claude CLI cannot take audio, so the
//                default provider is a local Whisper model via transformers.js.
import { spawn } from 'node:child_process';
import type { TranscriptSegment } from '../shared/types.ts';

export type ModelRole = 'model_1' | 'model_2' | 'model_3' | 'model_4' | 'model_5';

export interface ModelRequest<T> {
  role: ModelRole;
  /** Role-specific system instructions. */
  system: string;
  /** User content (the representations of the preceding state, serialized). */
  prompt: string;
  /** Absolute paths of images the model must look at. */
  images?: string[];
  /** Directory the images live in (granted read access). */
  imageDir?: string;
  /** Validates and normalizes the parsed JSON; throw to reject. */
  validate: (value: unknown) => T;
}

export interface ModelProvider {
  complete(req: { system: string; prompt: string; images?: string[]; imageDir?: string }): Promise<string>;
}

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional, e.g. "sonnet"
const CLI_TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS || 240_000);

export const claudeCliProvider: ModelProvider = {
  complete({ system, prompt, images, imageDir }) {
    const fullPrompt =
      `${system}\n\n` +
      (images?.length
        ? `Use the Read tool to look at these image files before answering:\n${images.map((p) => `- ${p}`).join('\n')}\n\n`
        : '') +
      `${prompt}\n\nRespond with ONLY the JSON value, no prose and no code fences.`;
    const args = ['-p', '--output-format', 'json'];
    if (images?.length) {
      args.push('--allowedTools', 'Read');
      if (imageDir) args.push('--add-dir', imageDir);
    }
    if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);

    const env = { ...process.env };
    delete env.CLAUDECODE;

    return new Promise((resolve, reject) => {
      const child = spawn(CLAUDE_BIN, args, { env, cwd: imageDir || process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error(`claude CLI timed out after ${CLI_TIMEOUT_MS} ms`));
      }, CLI_TIMEOUT_MS);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => {
        clearTimeout(timer);
        reject(e);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        try {
          const envelope = JSON.parse(out);
          if (envelope.is_error) return reject(new Error(`claude CLI error: ${envelope.result ?? envelope.subtype}`));
          resolve(String(envelope.result ?? ''));
        } catch {
          reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
        }
      });
      child.stdin.end(fullPrompt);
    });
  },
};

let provider: ModelProvider = claudeCliProvider;
export function setModelProvider(p: ModelProvider) {
  provider = p;
}

/** Extract the first JSON value from a model reply. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  try {
    return JSON.parse(body);
  } catch {
    const start = body.search(/[[{]/);
    if (start < 0) throw new Error('no JSON in model reply');
    const open = body[start];
    const close = open === '{' ? '}' : ']';
    const end = body.lastIndexOf(close);
    return JSON.parse(body.slice(start, end + 1));
  }
}

/** One typed model call; retries once when the output fails validation. */
export async function callModel<T>(req: ModelRequest<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      attempt === 0 ? req.prompt : `${req.prompt}\n\nYour previous reply was invalid (${String(lastError)}). Follow the JSON format exactly.`;
    try {
      const text = await provider.complete({ system: req.system, prompt, images: req.images, imageDir: req.imageDir });
      return req.validate(extractJson(text));
    } catch (e) {
      lastError = e instanceof Error ? e.message : e;
      console.warn(`[${req.role}] attempt ${attempt + 1} failed:`, lastError);
    }
  }
  throw new Error(`${req.role} failed: ${String(lastError)}`);
}

// ---------- model_1: speech → transcript ----------

const WHISPER_MODEL = process.env.WHISPER_MODEL || 'onnx-community/whisper-base';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let asrPromise: Promise<any> | null = null;

export async function transcribe(pcm16k: Float32Array): Promise<{ language: string; segments: TranscriptSegment[] }> {
  if (!asrPromise) {
    asrPromise = import('@huggingface/transformers').then(({ pipeline }) =>
      pipeline('automatic-speech-recognition', WHISPER_MODEL, { dtype: 'q8' }),
    );
  }
  const asr = await asrPromise;
  const out = await asr(pcm16k, { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 });
  const chunks: { timestamp: [number, number | null]; text: string }[] = out.chunks ?? [];
  const duration = pcm16k.length / 16000;
  const segments = chunks
    .map((c) => ({ start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? duration, text: c.text.trim() }))
    .filter((s) => s.text.length > 0);
  return { language: 'auto', segments };
}
