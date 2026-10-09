// End-to-end tests of every transformation through the HTTP API, with the deterministic fake model.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

process.env.SYSTEMX_FAKE_MODEL = '1';
process.env.SYSTEMX_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'systemx-test-'));

const { createServer } = await import('../server/index.js');
const { normalizeAttributes, normalizeRules } = await import('../server/schema.js');
const { MUSIC_PATTERNS } = await import('../server/patterns.js');
const { refinePattern } = await import('../server/tool1-refine.js');
const { chordFromNumeral, parseNumeral } = await import('../server/theory.js');
const { renderWav, readWav, writeMidi } = await import('../server/synth.js');
const { estimateTempo, estimateKey } = await import('../server/tool3-alignment.js');

let server, base;
before(async () => { server = createServer().listen(0); await new Promise((r) => server.once('listening', r)); base = `http://localhost:${server.address().port}`; });
after(() => server.close());

const post = async (p, body) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};

async function sketchTail(attributes, guidance) {
  const { matched } = await post('/api/match', { attributes });
  const { refinementRules } = await post('/api/rules', { attributes, guidance, matchedPatternId: matched.id });
  const { symbolicSketch } = await post('/api/refine', { attributes, matchedPatternId: matched.id, refinementRules });
  const preview = await post('/api/preview', { symbolicSketch });
  return { matched, refinementRules, symbolicSketch, preview };
}

test('process 1 → 2 → 3 through the API', async () => {
  // Process 1
  const { attributes, guidance } = await post('/api/expand', { intent: 'a calm song for a rainy afternoon' });
  assert.equal(attributes.mood, 'calm');
  assert.ok(guidance.length >= 1);
  const s1 = await sketchTail(attributes, guidance);
  assert.ok(s1.symbolicSketch.tracks.length >= 3);
  const wav = await fetch(base + s1.preview.sketchAudio.url);
  assert.equal(wav.headers.get('content-type'), 'audio/wav');
  assert.match(s1.preview.sketchVisual.svg, /^<svg/);

  // Process 2: human modify → guidance (with previous guidance) → sketch
  const attributes2 = { ...attributes, tempo: 140, energy: 5 };
  const { guidance: guidance2 } = await post('/api/guidance', { attributes: attributes2, previousGuidance: guidance });
  assert.equal(guidance2[0].attribute, 'overall');
  const s2 = await sketchTail(attributes2, guidance2);
  assert.equal(s2.symbolicSketch.tempo, 140);

  // Process 3: confirmation is required
  await assert.rejects(post('/api/music', { attributes: attributes2, symbolicSketch: s2.symbolicSketch }), /confirm/);
  const { music } = await post('/api/music', { attributes: attributes2, symbolicSketch: s2.symbolicSketch, confirmation: 'confirm' });
  assert.ok(music.seconds > 20);
  const { alignmentReport } = await post('/api/align', { attributes: attributes2, musicId: music.id });
  assert.ok(alignmentReport.rows.find((r) => r.attribute === 'tempo'));
  const { entry } = await post('/api/library', { attributes: attributes2, symbolicSketch: s2.symbolicSketch, sketchAudioUrl: s2.preview.sketchAudio.url, musicId: music.id, alignmentReport });
  const lib = await (await fetch(base + '/api/library')).json();
  assert.equal(lib.musicLibrary[0].id, entry.id);
  const { entry: accepted } = await post('/api/library/accept', { id: entry.id });
  assert.equal(accepted.status, 'accepted');
});

test('attributes are constrained to the fixed sets', () => {
  const a = normalizeAttributes({ genre: 'Polka', tempo: 999, key: 'db', instruments: ['kazoo', 'Piano'], energy: -2, bars: 3 });
  assert.equal(a.genre, 'pop');
  assert.equal(a.tempo, 180);
  assert.equal(a.key, 'C#');
  assert.deepEqual(a.instruments, ['piano']);
  assert.equal(a.energy, 1);
  assert.equal(a.bars, 8);
});

test('refinement rules cannot override the learner', () => {
  const a = normalizeAttributes({ key: 'E', mode: 'minor', tempo: 90, instruments: ['guitar', 'strings'] });
  const r = normalizeRules({ transposeTo: 'C', mode: 'major', tempo: 150, trackInstruments: { melody: 'synth', drums: true } }, a);
  assert.equal(r.transposeTo, 'E'); assert.equal(r.mode, 'minor'); assert.equal(r.tempo, 90);
  assert.ok(['guitar', 'strings'].includes(r.trackInstruments.melody));
  assert.equal(r.trackInstruments.drums, false);
});

test('roman numerals', () => {
  assert.deepEqual(chordFromNumeral('V7'), { root: 7, intervals: [0, 4, 7, 10] });
  assert.deepEqual(chordFromNumeral('bVII'), { root: 10, intervals: [0, 4, 7] });
  assert.deepEqual(chordFromNumeral('ii', 'minor'), { root: 2, intervals: [0, 3, 6] });
  assert.equal(parseNumeral('IM7').seventh, 'maj');
  assert.throws(() => parseNumeral('X'));
});

test('every pattern refines in every meter and mode, and analysis recovers tempo and key', () => {
  for (const p of MUSIC_PATTERNS) {
    for (const timeSignature of ['4/4', '3/4', '6/8']) for (const mode of ['major', 'minor']) {
      const a = normalizeAttributes({ key: 'A', mode, timeSignature, instruments: ['piano', 'bass', 'drums', 'pad'] });
      const s = refinePattern(p, normalizeRules({}, a), a);
      for (const t of s.tracks) for (const n of t.notes) assert.ok(n.pitch >= 20 && n.pitch <= 108 && n.start < s.bars * s.beatsPerBar);
    }
  }
  const p = MUSIC_PATTERNS.find((x) => x.id === 'sunny-pop');
  const a = normalizeAttributes({ key: 'G', mode: 'major', tempo: 112, instruments: ['piano', 'bass', 'drums'] });
  const s = refinePattern(p, normalizeRules({}, a), a);
  const { samples, sampleRate } = readWav(renderWav(s));
  assert.ok(Math.abs(estimateTempo(samples, sampleRate) - 112) <= 2);
  assert.equal(estimateKey(s).key, 'G');
  const midi = writeMidi(s);
  assert.equal(midi.subarray(0, 4).toString(), 'MThd');
});
