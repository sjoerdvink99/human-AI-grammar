// Model provider boundary. Every model step in the design goes through this file:
//   model_1 translate: audio_streams_1* -> transcripts_1*   => transcribe()
//   model_2 assign:    transcripts_1*  -> speech_codes_1*   => callModel({ role: 'model_2' ... })
// To swap providers, replace the bodies of callModel / transcribe.
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = +(process.env.MODEL_TIMEOUT_MS || 180000);

/** Per-role configuration, so model_1 and model_2 stay distinct. */
export const MODEL_ROLES = {
  model_2: { model: process.env.MODEL_2_MODEL || '', system: 'You are a careful qualitative coder of clinical team communication. You reply with JSON only.' },
};

function run(cmd, args, input, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${cmd} exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(input);
  });
}

/** Extract the first JSON value from a model's text reply (tolerates ```json fences). */
export function parseJsonReply(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const s = (fenced ? fenced[1] : text).trim();
  try { return JSON.parse(s); } catch { /* fall through */ }
  const start = s.search(/[[{]/);
  if (start < 0) throw new Error('Model reply contained no JSON');
  const open = s[start], close = open === '{' ? '}' : ']';
  const end = s.lastIndexOf(close);
  return JSON.parse(s.slice(start, end + 1));
}

/**
 * The single text-model entry point.
 * @param {{role: keyof MODEL_ROLES, prompt: string}} req
 * @returns {Promise<any>} parsed JSON reply
 */
export async function callModel({ role, prompt }) {
  const cfg = MODEL_ROLES[role] || {};
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (cfg.model) args.push('--model', cfg.model);
  if (cfg.system) args.push('--append-system-prompt', cfg.system);
  const raw = await run(CLAUDE_BIN, args, prompt, env);
  let envelope;
  try { envelope = JSON.parse(raw); } catch { throw new Error(`Unexpected CLI output: ${raw.slice(0, 300)}`); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  return parseJsonReply(String(envelope.result ?? ''));
}

// ---------- model_1: speech-to-text ----------

async function exists(p) { try { await fs.access(p); return true; } catch { return false; } }

async function whichBin(names) {
  for (const n of names) {
    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
      if (dir && (await exists(path.join(dir, n)))) return path.join(dir, n);
    }
  }
  return null;
}

/**
 * [model_1 translate] one audio stream -> utterances [{start,end,text}].
 * Backends, in order:
 *   1. openai-whisper CLI (`whisper`) if installed — real speech recognition.
 *   2. sidecar transcript `<audio>.json` ([{start,end,text}]) — used by the bundled demo data, because the
 *      Claude Code CLI (the only model available in this build) does not accept audio input.
 */
export async function transcribe(wavPath) {
  const whisper = await whichBin(['whisper']);
  if (whisper && process.env.DISABLE_WHISPER !== '1') {
    const outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'stt-'));
    await run(whisper, [wavPath, '--model', process.env.WHISPER_MODEL || 'base', '--language', 'en', '--output_format', 'json', '--output_dir', outDir], '', process.env);
    const j = JSON.parse(await fs.readFile(path.join(outDir, path.basename(wavPath).replace(/\.[^.]+$/, '') + '.json'), 'utf8'));
    return { backend: 'whisper', segments: j.segments.map((s) => ({ start: +s.start.toFixed(2), end: +s.end.toFixed(2), text: s.text.trim() })) };
  }
  const sidecar = wavPath.replace(/\.wav$/i, '.json');
  if (await exists(sidecar)) {
    const segs = JSON.parse(await fs.readFile(sidecar, 'utf8'));
    return { backend: 'sidecar', segments: segs.map((s) => ({ start: +s.start, end: +s.end, text: String(s.text) })) };
  }
  throw new Error(`No speech-to-text backend for ${path.basename(wavPath)}: install openai-whisper or provide ${path.basename(sidecar)}`);
}
