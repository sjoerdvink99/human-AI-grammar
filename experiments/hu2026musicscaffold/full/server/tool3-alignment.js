// @ts-check
// tool_3 evaluate — music alignment analysis: attributes_1 + music_1 → alignment_report_1.
// Deterministic analysis: tempo and energy are measured from the rendered audio; key, mode, meter, rhythm feel and
// instruments are measured from the song's symbolic score. Genre and mood cannot be measured and are left to the learner.
import { readWav } from './synth.js';
import { loadMedia } from './storage.js';
import { KEYS } from './schema.js';

/** Onset-strength envelope of an audio signal. */
function onsetEnvelope(samples, sampleRate, hop = 256) {
  const frames = Math.floor(samples.length / hop);
  const env = new Float32Array(frames);
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) e += samples[i] * samples[i];
    const le = Math.log(1e-6 + e);
    env[f] = Math.max(0, le - prev);
    prev = le;
  }
  return { env, frameRate: sampleRate / hop };
}

/** Autocorrelation of the onset envelope at a fractional lag. */
function acAt(env, lag) {
  let s = 0;
  for (let i = 0; i + lag + 1 < env.length; i++) {
    const j = i + lag;
    const j0 = Math.floor(j);
    s += env[i] * (env[j0] * (1 - (j - j0)) + env[j0 + 1] * (j - j0));
  }
  return s / env.length;
}

/**
 * Estimate tempo (BPM) from audio: a comb of autocorrelations at 1, 2 and 4 beats (so the beat agrees with the bar),
 * weighted by a log-normal tempo prior centred on 105 BPM.
 */
export function estimateTempo(samples, sampleRate) {
  const { env, frameRate } = onsetEnvelope(samples, sampleRate);
  let best = { bpm: 0, score: -Infinity };
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * frameRate;
    const comb = acAt(env, lag) + 0.5 * acAt(env, 2 * lag) + 0.25 * acAt(env, 4 * lag);
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 105) / 0.9) ** 2);
    const score = comb * prior;
    if (score > best.score) best = { bpm, score };
  }
  return Math.round(best.bpm);
}

/** Distinct note-onset times per second in the score (excluding sustained layers), a proxy for musical energy. */
export function eventRate(score) {
  const onsets = new Set();
  for (const t of score.tracks) if (!t.name.startsWith('Layer')) for (const n of t.notes) onsets.add(Math.round(n.start * 4));
  return onsets.size / ((score.bars * score.beatsPerBar * 60) / score.tempo);
}

// Krumhansl–Kessler key profiles.
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const corr = (a, b) => {
  const ma = a.reduce((x, y) => x + y, 0) / 12, mb = b.reduce((x, y) => x + y, 0) / 12;
  let n = 0, da = 0, db = 0;
  for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return n / Math.sqrt(da * db || 1);
};

/** Estimate key and mode from a duration-weighted pitch-class histogram of the score. */
export function estimateKey(score) {
  const hist = Array(12).fill(0);
  for (const t of score.tracks) if (t.instrument !== 'drums') for (const n of t.notes) hist[n.pitch % 12] += n.dur * (t.name === 'Bass' ? 2 : 1);
  let best = { key: 'C', mode: 'major', r: -2 };
  for (let k = 0; k < 12; k++) {
    for (const [mode, prof] of [['major', MAJOR_PROFILE], ['minor', MINOR_PROFILE]]) {
      const rotated = prof.map((_, i) => prof[(i - k + 12) % 12]);
      const r = corr(hist, rotated);
      if (r > best.r) best = { key: KEYS[k], mode: /** @type {string} */ (mode), r };
    }
  }
  return best;
}

const relativeOf = (key, mode) => {
  const k = KEYS.indexOf(key);
  return mode === 'major' ? { key: KEYS[(k + 9) % 12], mode: 'minor' } : { key: KEYS[(k + 3) % 12], mode: 'major' };
};

/** Fraction of off-beat eighth onsets that are delayed (swung). */
function swingRatio(score) {
  let off = 0, swung = 0;
  for (const t of score.tracks) for (const n of t.notes) {
    const frac = n.start - Math.floor(n.start);
    if (frac > 0.45 && frac < 0.7) { off++; if (frac > 0.52) swung++; }
  }
  return off ? swung / off : 0;
}

/**
 * @param {import('./schema.js').Attributes} attributes
 * @param {{ audioUrl: string, score: import('./tool1-refine.js').Score, seconds: number }} music
 */
export async function analyzeAlignment(attributes, music) {
  const { samples, sampleRate } = readWav(await loadMedia(music.audioUrl));
  const rows = [];
  const add = (attribute, wanted, measured, status, note) => rows.push({ attribute, wanted: String(wanted), measured: String(measured), status, note });

  const bpm = estimateTempo(samples, sampleRate);
  const ratio = bpm / attributes.tempo;
  const tempoStatus = Math.abs(ratio - 1) <= 0.06 ? 'match' : [0.5, 2, 1.5, 2 / 3, 4 / 3, 3 / 4].some((r) => Math.abs(ratio - r) < 0.06) ? 'close' : 'off';
  add('tempo', `${attributes.tempo} BPM`, `${bpm} BPM (from audio)`, tempoStatus,
    tempoStatus === 'match' ? 'The beat you hear moves at the speed you chose.'
      : tempoStatus === 'close' ? 'The strongest pulse is a half/double-time feel of your tempo, so it may feel slower or faster than the number says.'
        : 'The pulse you hear differs from your tempo — listen whether it still feels right.');

  const key = estimateKey(music.score);
  const rel = relativeOf(attributes.key, attributes.mode);
  const keyStatus = key.key === attributes.key && key.mode === attributes.mode ? 'match' : key.key === rel.key && key.mode === rel.mode ? 'close' : 'off';
  add('key & mode', `${attributes.key} ${attributes.mode}`, `${key.key} ${key.mode} (from notes)`, keyStatus,
    keyStatus === 'match' ? 'The notes centre on your chosen home note and scale.'
      : keyStatus === 'close' ? `The notes also fit ${key.key} ${key.mode}, the relative key — same notes, different home note, so the mood may feel ${key.mode === 'minor' ? 'darker' : 'brighter'} than planned.`
        : 'The notes lean towards a different key than planned.');

  const sr = swingRatio(music.score);
  const feel = sr > 0.5 ? 'swing' : 'straight';
  const rhythmStatus = attributes.rhythm === 'swing' ? (feel === 'swing' ? 'match' : 'off') : feel === 'swing' ? 'off' : 'match';
  add('rhythm', attributes.rhythm, `${feel} feel (${Math.round(sr * 100)}% off-beats delayed)`, rhythmStatus,
    rhythmStatus === 'match' ? 'The groove has the feel you asked for.' : 'The groove feel differs from your choice.');

  const meter = music.score.timeSignature;
  add('time signature', attributes.timeSignature, meter, meter === attributes.timeSignature ? 'match' : 'off', `Counted in ${music.score.beatsPerBar} beats per bar.`);

  const rate = eventRate(music.score);
  const energy = rate < 1.4 ? 1 : rate < 2.6 ? 2 : rate < 4.2 ? 3 : rate < 6 ? 4 : 5; // calibrated on the pattern library
  const de = Math.abs(energy - attributes.energy);
  add('energy', `${attributes.energy}/5`, `${energy}/5 (${rate.toFixed(1)} note events per second)`, de === 0 ? 'match' : de === 1 ? 'close' : 'off',
    de === 0 ? 'The amount of activity fits the energy you chose.' : energy > attributes.energy ? 'The song is busier than planned.' : 'The song is calmer than planned.');

  const used = [...new Set(music.score.tracks.map((t) => t.instrument))];
  const missing = attributes.instruments.filter((i) => !used.includes(i));
  add('instruments', attributes.instruments.join(', '), used.join(', '), missing.length ? 'close' : 'match',
    missing.length ? `Not heard: ${missing.join(', ')}.` : 'Every instrument you picked is playing.');

  add('genre', attributes.genre, '—', 'listen', 'Genre is not measured automatically. Does it sound like the style you wanted?');
  add('mood', attributes.mood, '—', 'listen', `Mood is up to your ears. Does it feel ${attributes.mood}?`);

  const scored = rows.filter((r) => r.status !== 'listen');
  const score = Math.round((scored.reduce((a, r) => a + (r.status === 'match' ? 1 : r.status === 'close' ? 0.5 : 0), 0) / scored.length) * 100);
  const offs = scored.filter((r) => r.status !== 'match').map((r) => r.attribute);
  const summary = `"${attributes.title}" is ${music.seconds} seconds long with ${music.score.sections?.length ?? 1} sections `
    + `(${(music.score.sections || []).map((s) => s.name).join(' → ')}). It matches ${score}% of the measurable parts of your plan. `
    + (offs.length ? `Take a closer listen to: ${offs.join(', ')}. ` : 'Everything measurable lines up with your plan. ')
    + 'Genre and mood are for you to judge — if something feels off, revise the attributes and generate again.';
  return { score, summary, rows };
}
