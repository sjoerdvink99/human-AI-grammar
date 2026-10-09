// Process 1, [model translate]~: speaker_embeddings + sentences -> speech.
// The model acts as the acoustic front-end of a TTS system: from each speaker embedding it plans the
// utterance (base timbre, pitch, pitch modulation, rate, phrasing, emphasis, pauses). The plan is
// validated, then rendered to audio by the local macOS `say` vocoder.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callModel, extractJson } from '../model.js';
import { EMBEDDING_LEGEND } from './translate.js';
import { AUDIO_DIR } from '../store.js';

const run = promisify(execFile);

const CANDIDATE_VOICES = [
  'Samantha', 'Daniel', 'Karen', 'Moira', 'Tessa', 'Rishi', 'Fred', 'Ralph', 'Albert', 'Junior', 'Kathy',
  'Zarvox', 'Trinoids', 'Whisper',
];
let availableVoices = null;
export async function getAvailableVoices() {
  if (availableVoices) return availableVoices;
  const tmp = path.join(AUDIO_DIR, '_probe.aiff');
  const ok = [];
  for (const v of CANDIDATE_VOICES) {
    try { await run('say', ['-v', v, '-o', tmp, 'a']); ok.push(v); } catch { /* not installed */ }
  }
  fs.rmSync(tmp, { force: true });
  availableVoices = ok;
  return ok;
}

const words = (s) => s.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);

/** Validate one utterance plan against the sentence; throws with a reason when invalid. */
export function validatePlan(plan, sentence, voices) {
  if (!plan || typeof plan !== 'object') throw new Error('plan is not an object');
  if (!voices.includes(plan.voice)) throw new Error(`voice "${plan.voice}" not in allowed set`);
  const num = (k, lo, hi) => {
    const v = Number(plan[k]);
    if (!Number.isFinite(v)) throw new Error(`${k} missing`);
    return Math.max(lo, Math.min(hi, Math.round(v)));
  };
  const out = {
    voice: plan.voice,
    base_pitch: num('base_pitch', 15, 90),
    rate_wpm: num('rate_wpm', 80, 350),
    segments: [],
  };
  if (!Array.isArray(plan.segments) || !plan.segments.length) throw new Error('segments missing');
  for (const s of plan.segments) {
    out.segments.push({
      text: String(s.text ?? ''),
      emphasis: ['none', 'moderate', 'strong'].includes(s.emphasis) ? s.emphasis : 'none',
      pitch_offset: Math.max(-25, Math.min(25, Math.round(Number(s.pitch_offset) || 0))),
      pause_after_ms: Math.max(0, Math.min(800, Math.round(Number(s.pause_after_ms) || 0))),
    });
  }
  const said = words(out.segments.map((s) => s.text).join(' ')).join(' ');
  if (said !== words(sentence).join(' ')) throw new Error('segments do not reproduce the sentence verbatim');
  return out;
}

const SYSTEM = `You are the acoustic front-end of a text-to-speech system for robot voices.
You receive speaker embeddings and one sentence. For each embedding you produce an utterance plan that a
vocoder renders. Respond with JSON only.`;

function buildPrompt(embeddings, sentence, voices) {
  return `Speaker embedding dimensions (values in [-1, 1]):
${EMBEDDING_LEGEND.map((l, i) => `  [${i}] ${l}`).join('\n')}

Available base timbres for the vocoder: ${voices.join(', ')}.
(Zarvox and Trinoids are fully synthetic, Whisper is unvoiced; Fred, Ralph, Albert, Junior, Kathy are
classic formant voices; the others are natural voices.)

Sentence: ${JSON.stringify(sentence)}

Embeddings:
${embeddings.map((e, i) => `  #${i}: [${e.join(', ')}]`).join('\n')}

For EACH embedding, in order, output a plan:
{"voice": <one of the available timbres>, "base_pitch": <15..90, vocoder pitch base; 35 ~ low male, 50 ~ neutral, 65 ~ high female/child>,
 "rate_wpm": <80..350>,
 "segments": [{"text": <consecutive words of the sentence>, "pitch_offset": <-25..25, added to base_pitch for this segment>,
               "emphasis": "none"|"moderate"|"strong", "pause_after_ms": <0..800>}]}
The segments must reproduce the sentence word for word, in order, with nothing added or removed.
The intonation contour is expressed only through per-segment pitch_offset: use short segments (1-3 words)
and large offsets for a wide f0_range, and a single segment or near-zero offsets for a monotone voice.
Neighbouring embeddings differ only slightly; keep the base timbre the same unless an embedding clearly
calls for a different one, so differences between neighbours are gradual.
Return a JSON array with exactly ${embeddings.length} plans and nothing else.`;
}

/** One model call for a batch of embeddings; returns validated plans (retries once on invalid output). */
export async function planUtterances(embeddings, sentence) {
  const voices = await getAvailableVoices();
  if (!voices.length) throw new Error('no macOS `say` voices available for rendering');
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const reply = await callModel({ system: SYSTEM, prompt: buildPrompt(embeddings, sentence, voices) });
      const arr = extractJson(reply);
      if (!Array.isArray(arr) || arr.length !== embeddings.length) throw new Error('wrong number of plans');
      return arr.map((p) => validatePlan(p, sentence, voices));
    } catch (e) { lastErr = e; }
  }
  throw new Error(`model output rejected: ${lastErr.message}`);
}

export function planToSayText(plan) {
  const emph = { none: '', moderate: '[[emph +]] ', strong: '[[emph +]] [[volm +0.2]] ' };
  const parts = [`[[rate ${plan.rate_wpm}]]`];
  for (const s of plan.segments) {
    parts.push(`[[pbas ${Math.max(1, Math.min(127, plan.base_pitch + s.pitch_offset))}]]`);
    parts.push(`${emph[s.emphasis]}${s.text}${s.emphasis === 'strong' ? ' [[volm -0.2]]' : ''}`);
    if (s.pause_after_ms) parts.push(`[[slnc ${s.pause_after_ms}]]`);
  }
  return parts.join(' ');
}

/** Vocoder: render a validated plan to a 22.05 kHz 16-bit WAV. Returns the file path. */
export async function renderPlan(plan) {
  const text = planToSayText(plan);
  const hash = crypto.createHash('sha1').update(plan.voice + text).digest('hex').slice(0, 16);
  const file = path.join(AUDIO_DIR, `speech_${hash}.wav`);
  if (!fs.existsSync(file)) {
    await run('say', ['-v', plan.voice, '--file-format=WAVE', '--data-format=LEI16@22050', '-o', file, text]);
  }
  return file;
}

/** The full step: embeddings + sentence -> speech (one WAV + plan per embedding). */
export async function synthesizeSpeech(embeddings, sentence) {
  const plans = await planUtterances(embeddings, sentence);
  const files = await Promise.all(plans.map(renderPlan));
  return plans.map((plan, i) => ({ plan, file: files[i] }));
}
