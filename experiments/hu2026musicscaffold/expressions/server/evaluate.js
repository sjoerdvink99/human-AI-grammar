// tool_3 evaluate: deterministic analysis of the generated music (its audio
// and the score it was rendered from) against the attributes. Produces
// alignment_report_1 (evaluation language).
import { parseMsk, totalBeats, beatsPerBar, NOTE_NAMES } from './msk.js';

// Krumhansl–Kessler key profiles
const MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function corr(a, b) {
  const ma = a.reduce((s, x) => s + x, 0) / a.length;
  const mb = b.reduce((s, x) => s + x, 0) / b.length;
  let num = 0; let da = 0; let db = 0;
  for (let i = 0; i < a.length; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

export function estimateKey(score) {
  const hist = new Array(12).fill(0);
  // Bass notes (lowest pitched track) count double: they disambiguate
  // relative major/minor keys that share a pitch collection.
  const pitchedTracks = score.tracks.filter((t) => t.events.some((e) => e.pitches.length));
  const avg = (t) => { const ps = t.events.flatMap((e) => e.pitches); return ps.reduce((s, x) => s + x, 0) / ps.length; };
  const bass = pitchedTracks.length > 1 ? pitchedTracks.reduce((a, b) => (avg(a) <= avg(b) ? a : b)) : null;
  for (const tr of score.tracks) {
    for (const e of tr.events) {
      for (const p of e.pitches) hist[p % 12] += e.dur;
      if (tr === bass && e.pitches.length) hist[Math.min(...e.pitches) % 12] += e.dur;
    }
  }
  let best = { key: 'C', mode: 'major', r: -2 };
  for (let k = 0; k < 12; k++) {
    for (const [mode, prof] of [['major', MAJOR], ['minor', MINOR]]) {
      const rot = prof.map((_, i) => prof[(i - k + 12) % 12]);
      const r = corr(hist, rot);
      if (r > best.r) best = { key: NOTE_NAMES[k], mode, r };
    }
  }
  return best;
}

const SYNONYMS = {
  drums: ['drums', 'drum', 'percussion', 'beat', 'hats', 'clap', 'kick', 'snare'],
  bass: ['bass', 'sub', 'bassline'],
  piano: ['piano', 'keys', 'rhodes', 'epiano'],
  keys: ['piano', 'keys', 'rhodes', 'organ'],
  synth: ['synth', 'lead', 'pad', 'arp'],
  pad: ['pad', 'strings', 'synth'],
  strings: ['strings', 'violin', 'cello', 'orchestra', 'pad'],
  guitar: ['guitar', 'acoustic', 'electric'],
  lead: ['lead', 'melody', 'synth'],
  melody: ['melody', 'lead', 'vocal'],
  bells: ['bell', 'bells', 'glockenspiel'],
};

function instrumentPresent(inst, trackNames) {
  const words = inst.toLowerCase().split(/[\s_-]+/);
  const cands = new Set(words);
  for (const w of words) for (const [k, syn] of Object.entries(SYNONYMS)) if (k === w || syn.includes(w)) syn.forEach((s) => cands.add(s));
  return trackNames.some((t) => [...cands].some((c) => t.includes(c) || c.includes(t)));
}

export function analyze(musicSrc, wavSamples) {
  const score = typeof musicSrc === 'string' ? parseMsk(musicSrc) : musicSrc;
  const beats = totalBeats(score);
  const bars = beats / beatsPerBar(score.meta);
  const notes = score.tracks.reduce((s, t) => s + t.events.length, 0);
  const density = notes / Math.max(1, beats); // events per beat
  const hasDrums = score.tracks.some((t) => t.wave === 'drums');
  let rms = 0;
  if (wavSamples?.length) {
    let s = 0;
    for (let i = 0; i < wavSamples.length; i++) s += wavSamples[i] * wavSamples[i];
    rms = Math.sqrt(s / wavSamples.length);
  }
  const energyScore = density * (score.meta.tempo / 100) + (hasDrums ? 1 : 0) + rms * 4;
  const energy = energyScore < 2.2 ? 'low' : energyScore < 4.5 ? 'medium' : 'high';
  return {
    tempo: score.meta.tempo,
    meter: score.meta.meter,
    declared_key: `${score.meta.key} ${score.meta.mode}`,
    estimated: estimateKey(score),
    bars: Math.round(bars * 10) / 10,
    seconds: Math.round((beats * 60) / score.meta.tempo),
    density: Math.round(density * 100) / 100,
    rms: Math.round(rms * 1000) / 1000,
    energy,
    energyScore: Math.round(energyScore * 100) / 100,
    tracks: score.tracks.map((t) => t.name),
  };
}

export function evaluateAlignment(attributes, musicSrc, wavSamples) {
  const f = analyze(musicSrc, wavSamples);
  const checks = [];
  const add = (aspect, expected, observed, ok, note) => checks.push({ aspect, expected, observed, ok, note });

  const dt = Math.abs(f.tempo - attributes.tempo_bpm);
  add('tempo', `${attributes.tempo_bpm} BPM`, `${f.tempo} BPM`, dt <= 6, dt <= 6 ? 'within ±6 BPM' : `off by ${dt} BPM`);

  const keyOk = f.estimated.key === attributes.key && f.estimated.mode === attributes.mode;
  const pc = (k) => NOTE_NAMES.indexOf(k);
  const relShift = attributes.mode === 'major' ? 9 : 3; // relative minor / major
  const relative = !keyOk && f.estimated.mode !== attributes.mode
    && pc(f.estimated.key) === (pc(attributes.key) + relShift) % 12;
  add('key', `${attributes.key} ${attributes.mode}`, `${f.estimated.key} ${f.estimated.mode} (estimated from pitch content, r=${f.estimated.r.toFixed(2)})`,
    keyOk || relative, keyOk ? 'pitch content centres on the requested key'
      : relative ? 'same pitch collection (relative key); tonal centre is ambiguous'
      : 'pitch content suggests a different tonal centre');

  add('meter', attributes.time_signature, f.meter, f.meter === attributes.time_signature);

  const barOk = Math.abs(f.bars - attributes.bars) <= Math.max(2, attributes.bars * 0.25);
  add('length', `${attributes.bars} bars`, `${f.bars} bars (${f.seconds}s)`, barOk);

  const levels = ['low', 'medium', 'high'];
  const eOk = Math.abs(levels.indexOf(f.energy) - levels.indexOf(attributes.energy)) === 0;
  add('energy', attributes.energy, `${f.energy} (density ${f.density} events/beat, loudness ${f.rms})`, eOk);

  const missing = attributes.instruments.filter((i) => !instrumentPresent(i, f.tracks));
  add('instruments', attributes.instruments.join(', '), f.tracks.join(', '), missing.length === 0,
    missing.length ? `not found: ${missing.join(', ')}` : 'all requested instruments present');

  const score = checks.filter((c) => c.ok).length;
  const lines = checks.map((c) => `${c.ok ? '✓' : '✗'} ${c.aspect}: expected ${c.expected}; found ${c.observed}${c.note ? ` — ${c.note}` : ''}.`);
  const verdict = score === checks.length ? 'The music is fully aligned with the attributes.'
    : score >= checks.length - 2 ? 'The music is mostly aligned with the attributes.'
    : 'The music diverges from the attributes in several respects; consider adjusting them and re-sketching.';
  return { text: `${verdict}\n${lines.join('\n')}`, checks, score, total: checks.length, features: f };
}
