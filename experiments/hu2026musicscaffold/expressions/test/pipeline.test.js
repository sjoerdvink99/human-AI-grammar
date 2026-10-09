import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMsk, serializeMsk, applyRules, totalBeats, beatsPerBar } from '../server/msk.js';
import { loadPatterns } from '../server/patterns.js';
import { renderSamples, renderWav, decodeWav } from '../server/synth.js';
import { renderPianoRoll } from '../server/pianoroll.js';
import { evaluateAlignment, estimateKey } from '../server/evaluate.js';
import { validateAttributes, validateRules } from '../server/schemas.js';
import { app } from '../server/index.js';

test('all seed patterns parse, have equal-length tracks and round-trip', () => {
  const ps = loadPatterns();
  assert.ok(ps.length >= 10);
  for (const p of ps) {
    const s = parseMsk(p.source);
    const lens = new Set(s.tracks.map((t) => t.length));
    assert.equal(lens.size, 1, `${p.id} tracks differ in length: ${[...lens]}`);
    assert.equal(totalBeats(s) % beatsPerBar(s.meta), 0, `${p.id} not whole bars`);
    const again = parseMsk(serializeMsk(s));
    assert.deepEqual(again.tracks.map((t) => t.events.length), s.tracks.map((t) => t.events.length));
  }
});

test('key estimation recognises the seed patterns', () => {
  let hits = 0;
  for (const p of loadPatterns()) {
    const k = estimateKey(parseMsk(p.source));
    if (k.key === p.meta.key && k.mode === p.meta.mode) hits++;
  }
  assert.ok(hits >= 8, `only ${hits} keys recognised`);
});

test('tool_1 applyRules transposes, changes mode, tempo and repeats', () => {
  const src = loadPatterns().find((p) => p.id === 'pop_ballad').source;
  const out = parseMsk(applyRules(src, {
    tempo_bpm: 90, transpose_semitones: 2, mode: 'minor', instruments: { melody: 'square' },
    velocity_scale: 1.2, density: 'keep', repeat: 2, drop_tracks: [],
  }));
  assert.equal(out.meta.tempo, 90);
  assert.equal(out.meta.key, 'D');
  assert.equal(out.meta.mode, 'minor');
  assert.equal(out.tracks.find((t) => t.name === 'melody').wave, 'square');
  assert.equal(totalBeats(out), 32);
  const k = estimateKey(out);
  assert.equal(`${k.key} ${k.mode}`, 'D minor');
});

test('tool_1 density rules keep track lengths', () => {
  const src = loadPatterns().find((p) => p.id === 'folk_acoustic').source;
  for (const density of ['sparser', 'denser']) {
    const out = parseMsk(applyRules(src, { density, repeat: 1 }));
    assert.equal(totalBeats(out), 16);
  }
});

test('tool_2 renders WAV and SVG', () => {
  const src = loadPatterns()[0].source;
  const wav = renderWav(src);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  const { samples } = decodeWav(wav);
  assert.ok(samples.length > 22050);
  assert.ok(samples.some((x) => Math.abs(x) > 0.05));
  assert.match(renderPianoRoll(src), /^<svg/);
});

test('tool_3 alignment report flags mismatches', () => {
  const src = loadPatterns().find((p) => p.id === 'edm_drive').source;
  const attrs = validateAttributes({ genre: 'edm', mood: 'euphoric', tempo_bpm: 128, key: 'A', mode: 'minor', energy: 'high', instruments: ['synth', 'bass', 'drums'], time_signature: '4/4', bars: 4 });
  const ok = evaluateAlignment(attrs, src, renderSamples(src));
  assert.equal(ok.checks.find((c) => c.aspect === 'tempo').ok, true);
  assert.equal(ok.checks.find((c) => c.aspect === 'key').ok, true);
  assert.equal(ok.checks.find((c) => c.aspect === 'instruments').ok, true);
  const bad = evaluateAlignment({ ...attrs, tempo_bpm: 70, key: 'F#', mode: 'major', instruments: ['violin'] }, src, renderSamples(src));
  assert.ok(bad.score < ok.score);
  assert.match(bad.text, /✗ tempo/);
});

test('attributes and rules validation enforce the representation', () => {
  assert.throws(() => validateAttributes({ genre: 'x', mood: 'y', tempo_bpm: 400, key: 'H', mode: 'lydian', energy: 'x', instruments: [], time_signature: '5/4', bars: 1 }));
  assert.equal(validateAttributes({ genre: 'x', mood: 'y', tempo_bpm: 100, key: 'Bb', mode: 'major', energy: 'low', instruments: 'piano, bass', time_signature: '4/4', bars: 8 }).key, 'A#');
  const r = validateRules({ tempo_bpm: 999, instruments: { nope: 'sine', bass: 'laser' }, drop_tracks: ['bass', 'melody'] }, ['bass', 'melody']);
  assert.equal(r.tempo_bpm, 220);
  assert.deepEqual(r.instruments, {});
  assert.deepEqual(r.drop_tracks, []);
});

test('end-to-end API walk-through of processes 1–3 (mock model)', async () => {
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const post = async (p, b) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    const j = await r.json();
    assert.equal(r.status, 200, JSON.stringify(j));
    return j;
  };
  try {
    // Process 1
    const { attributes, guidance } = await post('/api/expand', { intent: 'calm lofi for studying' });
    const mp = await post('/api/match', { attributes, guidance });
    const rules = await post('/api/rules', { attributes, guidance, matched_pattern: { id: mp.id } });
    const { symbolic_sketch } = await post('/api/apply', { matched_pattern: { id: mp.id }, refinement_rules: rules });
    const r = await post('/api/render', { symbolic_sketch });
    assert.match(r.sketch_audio, /^data:audio\/wav;base64,/);
    // Process 2
    const attributes2 = { ...attributes, tempo_bpm: 70 };
    const g2 = await post('/api/guidance', { attributes: attributes2, previous_guidance: guidance });
    assert.ok(g2.guidance.length >= 3);
    // Process 3
    const { music } = await post('/api/compose', { attributes, symbolic_sketch, confirmation: 'confirm' });
    const report = await post('/api/evaluate', { attributes, music });
    assert.ok(report.total > 0);
    const lib = await post('/api/library', { attributes, symbolic_sketch, music, alignment_report: report });
    assert.equal(lib.library[0].id, music.id);
    const g3 = await post('/api/guidance', { attributes: attributes2, use_library: true });
    assert.ok(g3.guidance.length >= 3);
    const audio = await fetch(base + music.audio_url);
    assert.equal(audio.status, 200);
  } finally { server.close(); }
});
