// The single model entry point. Swap the provider by replacing `complete()`.
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);
const MAX_PARALLEL = Number(process.env.MODEL_PARALLEL || 4);

let running = 0;
const queue = [];
async function withSlot(fn) {
  if (running >= MAX_PARALLEL) await new Promise((r) => queue.push(r));
  running++;
  try { return await fn(); }
  finally { running--; queue.shift()?.(); }
}

export function providerInfo() {
  return { provider: 'claude-code-cli', model: process.env.CLAUDE_MODEL || '(CLI default)' };
}

/** Provider: send a prompt, get the model's text answer. */
export function complete(prompt) {
  return withSlot(() => new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json'];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model timeout')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error('claude error: ' + env.result));
        resolve(String(env.result ?? ''));
      } catch (e) { reject(new Error('bad CLI output: ' + out.slice(0, 300))); }
    });
    child.stdin.end(prompt);
  }));
}

function parseJsonObject(text) {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const s = cleaned.indexOf('{');
  const e = cleaned.lastIndexOf('}');
  if (s < 0 || e < s) throw new Error('no JSON object in model output');
  return JSON.parse(cleaned.slice(s, e + 1));
}

// ---------------------------------------------------------------------------
// Operations — one prompt per design operation.

/**
 * model_2 extract: pitch_estimates / detected_pitches.
 * Input: frames of pitch candidates computed by deterministic code.
 * Output: one f0 (Hz, 0 = unvoiced) per frame, snapped to a candidate.
 */
async function extractPitch(input) {
  const frames = input?.frames;
  if (!Array.isArray(frames) || frames.length === 0) return { f0: [] };
  const lines = frames.map((f, i) =>
    `${i} ${f.t.toFixed(2)} ${Math.round(f.db)}dB ` +
    (f.c.length ? f.c.map(([hz, c]) => `${Math.round(hz)}:${c.toFixed(2)}`).join(' ') : '-'),
  );
  const prompt = [
    'You are the pitch-extraction model of a singing tutor. You receive analysis frames of an isolated singing voice.',
    'Each line: frame index, time in seconds, loudness in dB, then pitch candidates as Hz:confidence (higher confidence = more periodic). "-" means no candidate.',
    'Choose the sung fundamental frequency for every frame. Rules:',
    '- Pick one of the listed candidates, or 0 if the frame is unvoiced (quiet, breath, consonant, or no reliable candidate).',
    '- Prefer a smooth melodic contour: avoid isolated octave jumps; a sung note usually lasts several frames.',
    '- Typical singing range is 80-1000 Hz.',
    `Return ONLY a JSON object {"f0":[...]} with exactly ${frames.length} numbers, in frame order.`,
    '',
    ...lines,
  ].join('\n');
  const obj = parseJsonObject(await complete(prompt));
  if (!Array.isArray(obj.f0)) throw new Error('model output missing f0 array');
  // Validation: exact length, each value 0 or snapped to a listed candidate.
  return {
    f0: frames.map((f, i) => {
      const v = Number(obj.f0[i]);
      if (!Number.isFinite(v) || v <= 0 || f.c.length === 0) return 0;
      let best = 0;
      let bestErr = Infinity;
      for (const [hz] of f.c) {
        const e = Math.abs(Math.log2(v / hz));
        if (e < bestErr) { bestErr = e; best = hz; }
      }
      return bestErr < 0.05 ? best : 0;
    }),
  };
}

const OPS = { extractPitch };

export async function callModel(op, input) {
  const fn = OPS[op];
  if (!fn) throw new Error(`unknown model operation: ${op}`);
  return fn(input);
}
