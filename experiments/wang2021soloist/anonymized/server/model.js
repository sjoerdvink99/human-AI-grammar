// Model steps of the design. Both go through runModel() (server/provider.js).
//   model_1 decompose : mixture audio (r2) → vocals (r3) + accompaniment (r4)
//   model_2 extract   : vocal audio → pitch contour(s) (r6* in P1, r17 in P4)
// A language model cannot read waveforms, so each step hands the model a compact
// numeric description and gets back a structured decision that tool code applies.
import { runModel } from './provider.js';
import { audioFeatures, applySeparation, readPcm, yin } from './tools1.js';
import { hzToMidi } from '../shared/analysis.js';

// ---------------------------------------------------------------- model_1
const SEPARATION_SCHEMA = {
  type: 'object',
  properties: {
    vocal_low_hz: { type: 'number', description: 'high-pass edge of the vocal band' },
    vocal_high_hz: { type: 'number', description: 'low-pass edge of the vocal band' },
    side_gain: { type: 'number', description: 'gain of the stereo side signal in the accompaniment (0–2)' },
    vocal_gain: { type: 'number', description: 'make-up gain for the vocal stem (0.5–4)' },
    rationale: { type: 'string' },
  },
  required: ['vocal_low_hz', 'vocal_high_hz', 'side_gain', 'vocal_gain', 'rationale'],
};

const DEFAULT_PLAN = { vocal_low_hz: 150, vocal_high_hz: 4000, side_gain: 1.4, vocal_gain: 1.5, rationale: 'default plan' };

function clampPlan(p) {
  const c = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const lo = c(p.vocal_low_hz, 60, 400, DEFAULT_PLAN.vocal_low_hz);
  const hi = c(p.vocal_high_hz, Math.max(lo + 500, 1500), 10000, DEFAULT_PLAN.vocal_high_hz);
  return {
    vocal_low_hz: Math.round(lo), vocal_high_hz: Math.round(hi),
    side_gain: +c(p.side_gain, 0, 2, DEFAULT_PLAN.side_gain).toFixed(2),
    vocal_gain: +c(p.vocal_gain, 0.5, 4, DEFAULT_PLAN.vocal_gain).toFixed(2),
    rationale: String(p.rationale || '').slice(0, 600),
  };
}

export async function decompose(mixPath, vocalsPath, accPath) {
  const features = await audioFeatures(mixPath);
  const res = await runModel({
    task: 'model_1 decompose',
    system:
      'You are model_1, an audio source-separation planner. You cannot hear audio; you receive measured features of a ' +
      'song mixture and choose parameters for a mid/side + band-split separator that produces a VOCALS stem and an ' +
      'ACCOMPANIMENT stem. The separator works like this: vocals = mid channel (L+R)/2 band-passed to ' +
      '[vocal_low_hz, vocal_high_hz] times vocal_gain; accompaniment = mid below vocal_low_hz + mid above vocal_high_hz ' +
      '+ side (L−R)/2 times side_gain. Lead vocals are usually panned centre and concentrated in 150–4000 Hz. If the ' +
      'mix is near-mono (correlation near 1, very low side energy) the side signal carries little accompaniment, so ' +
      'narrow the vocal band to keep more instruments in the accompaniment. If there is strong side energy, a wider ' +
      'vocal band is fine and side_gain can be raised.',
    prompt: `Mixture features (JSON):\n${JSON.stringify(features, null, 1)}\n\nReturn the separation parameters as JSON.`,
    schema: SEPARATION_SCHEMA,
    local: () => DEFAULT_PLAN,
  });
  const plan = clampPlan(res.output);
  await applySeparation(plan, mixPath, vocalsPath, accPath);
  return { plan, features, provider: res.provider, degraded: res.degraded };
}

// ---------------------------------------------------------------- model_2
const PITCH_SCHEMA = {
  type: 'object',
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          octave_fixes: {
            type: 'array',
            items: {
              type: 'object',
              properties: { from: { type: 'integer' }, to: { type: 'integer' }, shift: { type: 'integer', enum: [-24, -12, 12, 24] } },
              required: ['from', 'to', 'shift'],
            },
          },
          unvoiced: {
            type: 'array',
            items: { type: 'object', properties: { from: { type: 'integer' }, to: { type: 'integer' } }, required: ['from', 'to'] },
          },
        },
        required: ['id', 'octave_fixes', 'unvoiced'],
      },
    },
  },
  required: ['segments'],
};

/** Compact text line per segment: frame MIDI values rounded to 0.5, '-' = unvoiced, '?' suffix = low confidence. */
function encodeRaw(id, raw) {
  const vals = raw.hz.map((h, i) => (h > 0 ? `${(Math.round(hzToMidi(h) * 2) / 2).toString()}${raw.ap[i] > 0.1 ? '?' : ''}` : '-'));
  return `${id} (${raw.hz.length} frames): ${vals.join(' ')}`;
}

/** Deterministic octave-jump/voicing cleanup used by the local provider. */
function localPitchCleanup(items) {
  return {
    segments: items.map(({ id, raw }) => {
      const midi = raw.hz.map((h) => (h > 0 ? hzToMidi(h) : null));
      const voiced = midi.filter((m) => m != null).sort((a, b) => a - b);
      const med = voiced.length ? voiced[voiced.length >> 1] : 60;
      const octave_fixes = [];
      const unvoiced = [];
      midi.forEach((m, i) => {
        if (m == null) return;
        const d = m - med;
        if (d > 9) octave_fixes.push({ from: i, to: i, shift: -12 });
        else if (d < -9) octave_fixes.push({ from: i, to: i, shift: 12 });
        const prev = midi[i - 1], next = midi[i + 1];
        if (prev == null && next == null) unvoiced.push({ from: i, to: i });
      });
      return { id, octave_fixes, unvoiced };
    }),
  };
}

function applyPitchCorrections(raw, corr) {
  const hz = raw.hz.slice();
  const n = hz.length;
  const clampI = (i) => Math.max(0, Math.min(n - 1, i | 0));
  for (const f of corr?.octave_fixes || []) {
    if (![-24, -12, 12, 24].includes(f.shift)) continue;
    for (let i = clampI(f.from); i <= clampI(f.to); i++) if (hz[i] > 0) hz[i] = +(hz[i] * 2 ** (f.shift / 12)).toFixed(2);
  }
  for (const u of corr?.unvoiced || []) for (let i = clampI(u.from); i <= clampI(u.to); i++) hz[i] = 0;
  return hz;
}

/**
 * model_2 extract. items: [{id, start, end}] regions of `wavPath`.
 * Returns contours [{segmentId, t0, hop, hz[]}] with t0 = item.start + offset (seconds).
 */
export async function extractPitch(wavPath, items) {
  const sr = 16000;
  const pcm = await readPcm(wavPath, { sampleRate: sr, channels: 1 });
  const raws = items.map((it) => ({ id: it.id, start: it.start, raw: yin(pcm, sr, it.start, it.end) }));
  const res = await runModel({
    task: 'model_2 extract',
    system:
      'You are model_2, a singing-pitch extractor. A YIN tracker produced frame-level pitch candidates (MIDI numbers, ' +
      '20 ms per frame, "-" = no pitch, "?" = low-confidence) for sung vocal phrases, possibly with instrument bleed. ' +
      'Produce the singer\'s melody by returning corrections only: octave_fixes for frame ranges where the tracker ' +
      'jumped an octave (or two) away from the surrounding melody (shift in semitones that should be ADDED), and ' +
      'unvoiced ranges for frames that are noise, breaths, consonants, or isolated spurious values. Frame indices are ' +
      '0-based and inclusive. Keep genuine melodic leaps. Return an entry for every segment id, with empty arrays if ' +
      'nothing needs fixing.',
    prompt: raws.map((r) => encodeRaw(r.id, r.raw)).join('\n'),
    schema: PITCH_SCHEMA,
    local: () => localPitchCleanup(raws),
  });
  const byId = new Map((res.output.segments || []).map((s) => [String(s.id), s]));
  const contours = raws.map((r) => ({
    segmentId: r.id,
    t0: +(r.start + r.raw.t0).toFixed(3),
    hop: r.raw.hop,
    hz: applyPitchCorrections(r.raw, byId.get(r.id)),
  }));
  return { contours, provider: res.provider, degraded: res.degraded };
}
