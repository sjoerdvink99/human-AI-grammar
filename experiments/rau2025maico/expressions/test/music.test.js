import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseMelody, toNotation, validateSamples, extractMetrics, similarityMatrix, intervals, mdsLayout,
  applyFilters, kMedoids, agglomerative, clusterSummaries, composePolyphonic, sharedVoiceLinks, toMidi, METRICS,
} from '../public/shared/music.js';
import { generateSamples, buildPrompt, normalizeSettings } from '../server/generate.js';

const mel = t => ({ id: t, text: t, notes: parseMelody(t).notes });

test('notation round-trips', () => {
  const t = 'C4:2 R:1 F#4:1 Bb3:4';
  const p = parseMelody(t);
  assert.equal(p.notes.length, 3);
  assert.equal(p.length, 8);
  assert.equal(p.notes[2].pitch, 58);
  assert.equal(toNotation(p.notes), 'C4:2 R:1 F#4:1 A#3:4');
  assert.deepEqual(parseMelody('X9:2 C4:0').errors, ['X9:2', 'C4:0']);
});

test('validateSamples trims, folds range, drops invalid and duplicates', () => {
  const res = validateSamples('C4:4', ['D4:2 E4:2 F4:2 G4:2', 'D4:2 E4:2 F4:2 G4:2', 'junk', 'C7:2 D4:2 E4:2'], { steps: 6, low: 55, high: 72 });
  assert.equal(res.samples.length, 2);
  assert.equal(res.dropped.length, 2);
  assert.ok(Math.max(...res.samples[1].notes.map(n => n.pitch)) <= 72);
  assert.ok(res.samples.every(s => s.notes.every(n => n.start + n.dur <= 10)));
});

test('metrics, similarity, layout, clustering', () => {
  const s = ['C4:2 D4:2 E4:2 F4:2 G4:2', 'C4:2 D4:2 E4:2 F4:2 A4:2', 'C4:1 C5:1 C4:1 C5:1 F#4:4', 'C4:1 C5:1 C4:1 B4:1 F#4:4'].map(mel);
  const m = s.map(x => extractMetrics(x.notes));
  assert.equal(m[0].stepwise, 1);
  assert.equal(m[2].maxLeap, 12);
  const S = similarityMatrix(m, METRICS.map(x => x.key), s.map(x => intervals(x.notes)));
  assert.ok(S[0][1] > S[0][2]);
  const L = mdsLayout(S);
  assert.equal(L.length, 4);
  const d = (a, b) => Math.hypot(L[a].x - L[b].x, L[a].y - L[b].y);
  assert.ok(d(0, 1) < d(0, 2));
  for (const labels of [kMedoids(S, 2), agglomerative(S, 2)]) {
    assert.equal(labels[0], labels[1]);
    assert.equal(labels[2], labels[3]);
    assert.notEqual(labels[0], labels[2]);
  }
  const sum = clusterSummaries(m, [0, 0, 1, 1], [0, 1], ['notes']);
  assert.equal(sum[0].mean.notes, 5);
});

test('filters produce a new subset', () => {
  const s = ['C4:2 D4:2 E4:2', 'C4:1 C6:1'].map(mel);
  const { kept, removed } = applyFilters(s, { maxLeap: 12 });
  assert.equal(kept.length, 1);
  assert.deepEqual(removed[0].reasons, ['leap too large']);
});

test('polyphonic composition and shared voice links', () => {
  const s = ['C5:4 E5:4 G5:4', 'C4:4 G4:4 E4:4', 'E4:4 C4:4 C4:4'].map(mel);
  const pieces = composePolyphonic(s, { voices: 2, maxPieces: 10 });
  assert.equal(pieces.length, 3);
  assert.ok(pieces.every(p => p.voiceNotes.length === 2));
  const g = sharedVoiceLinks(pieces);
  assert.equal(g.links.length, 3);
});

test('MIDI writer emits a valid header', () => {
  const bytes = toMidi([parseMelody('C4:2 E4:2').notes]);
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'MThd');
});

test('generateSamples through the mock provider', async () => {
  process.env.MODEL_PROVIDER = 'mock';
  const out = await generateSamples('C4:2 E4:2', { count: 5, steps: 16 });
  assert.equal(out.raw.length, 5);
  assert.ok(out.samples.length >= 1);
  assert.match(buildPrompt('C4:2', normalizeSettings({ count: 3 })), /COUNT=3/);
  await assert.rejects(generateSamples('nonsense', {}));
});
