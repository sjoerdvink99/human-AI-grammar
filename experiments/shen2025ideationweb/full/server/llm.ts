// The single place where model providers live. Swap providers by editing runModel / embedTexts.
import { spawn } from 'node:child_process';
import os from 'node:os';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL; // optional, e.g. "claude-sonnet-5-5"
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);

/** Raw text completion through the locally installed Claude Code CLI. */
export async function runModel(prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    // Run from the temp dir so the CLI does not pick up this repository as project context.
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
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
        if (envelope.is_error) return reject(new Error(`model error: ${envelope.result ?? 'unknown'}`));
        if (typeof envelope.result !== 'string') return reject(new Error('model returned no result'));
        resolve(envelope.result);
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${err || out}`.slice(0, 800)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON value from a model reply (tolerates code fences and prose). */
export function parseJsonReply(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model reply');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Typed model call: prompt -> validated JSON. Retries once when the output fails validation,
 * because generative output (~) is not guaranteed to follow the schema.
 */
export async function callModel<T>(prompt: string, validate: (v: unknown) => T, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const reply = await runModel(
        i === 0 ? prompt : `${prompt}\n\nYour previous reply was invalid (${String(lastErr)}). Reply with valid JSON only.`,
      );
      return validate(parseJsonReply(reply));
    } catch (e) {
      lastErr = e instanceof Error ? e.message : e;
    }
  }
  throw new Error(`model output invalid: ${String(lastErr)}`);
}

// ---------------------------------------------------------------------------------------------
// model_2: text embedding model.
// No embedding API is available in this environment. The default provider asks the LLM to place each
// text on a fixed list of named semantic axes, which gives a fixed-length, comparable vector per text.
// EMBED_PROVIDER=local selects a deterministic hashed bag-of-words embedding instead (also the fallback).

export const SEMANTIC_AXES = [
  'mechanical', 'electrical', 'electronic/digital', 'chemical', 'biological/organic', 'thermal',
  'fluid/hydraulic/pneumatic', 'optical/light', 'acoustic', 'magnetic', 'structural/load-bearing',
  'textile/soft', 'rigid/solid', 'modular', 'portable/handheld', 'large-scale/infrastructure',
  'household/domestic', 'medical/health', 'transport/mobility', 'agricultural/nature',
  'industrial/manufacturing', 'human-operated', 'automatic/autonomous', 'sensing/measuring',
  'storing/containing', 'moving/transporting', 'joining/fastening', 'separating/filtering',
  'transforming energy', 'protecting/shielding', 'communicating/signalling', 'nature-inspired',
];

export async function embedTexts(texts: string[]): Promise<number[][]> {
  if (process.env.EMBED_PROVIDER === 'local') return texts.map(localEmbed);
  const prompt = [
    'You are acting as a text embedding model.',
    `For each numbered text below, rate how strongly it relates to each of these ${SEMANTIC_AXES.length} semantic axes, in order, on a scale from 0 to 1:`,
    SEMANTIC_AXES.map((a, i) => `${i + 1}. ${a}`).join('\n'),
    '',
    'Texts:',
    texts.map((t, i) => `[${i}] ${t}`).join('\n'),
    '',
    `Reply with JSON only: an array with one entry per text, each entry an array of exactly ${SEMANTIC_AXES.length} numbers.`,
  ].join('\n');
  try {
    return await callModel(prompt, (v) => {
      if (!Array.isArray(v) || v.length !== texts.length) throw new Error('wrong number of vectors');
      return v.map((row) => {
        if (!Array.isArray(row) || row.length !== SEMANTIC_AXES.length) throw new Error('wrong vector length');
        // centre ratings around 0 so that unrelated texts are near-orthogonal (cosine distance ~1)
        return row.map((x) => Math.max(0, Math.min(1, Number(x) || 0)) - 0.5);
      });
    });
  } catch (e) {
    console.warn('[embedTexts] falling back to local embedding:', e instanceof Error ? e.message : e);
    return texts.map(localEmbed);
  }
}

const STOP = new Set('a an the and or of to in on for with by is are be it its that this as at from into can which'.split(' '));

/** Deterministic hashed bag-of-words (unigrams + character trigrams), 256 dims, L2-normalised. */
export function localEmbed(text: string): number[] {
  const dim = 256;
  const v = new Array(dim).fill(0);
  const hash = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0) % dim;
  };
  const words = text.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => !STOP.has(w)) ?? [];
  for (const w of words) {
    v[hash(w)] += 1;
    const p = `#${w}#`;
    for (let i = 0; i + 3 <= p.length; i++) v[hash(p.slice(i, i + 3))] += 0.3;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
