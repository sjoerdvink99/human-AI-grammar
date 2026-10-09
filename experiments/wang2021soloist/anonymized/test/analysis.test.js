import test from 'node:test';
import assert from 'node:assert/strict';
import { contourToNotes, matchPassages, evaluateTake, assignLabels, foldedCents, selectNotes, scoreAt } from '../shared/analysis.js';
import { extractSegments, yin } from '../server/tools1.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);

test('contourToNotes splits on pitch changes', () => {
  const frames = [...Array(20).fill(hz(60)), ...Array(20).fill(hz(64)), ...Array(5).fill(0)];
  const notes = contourToNotes([{ t0: 1, hop: 0.02, hz: frames }]);
  assert.equal(notes.length, 2);
  assert.ok(Math.abs(notes[0].midi - 60) < 0.01 && Math.abs(notes[1].midi - 64) < 0.01);
});

test('matchPassages finds transposed repetition', () => {
  const mk = (t, ms) => ms.map((m, i) => ({ start: t + i * 0.5, end: t + i * 0.5 + 0.4, midi: m }));
  const notes = [...mk(0, [60, 62, 64, 60]), ...mk(4, [67, 65, 64, 62]), ...mk(8, [62, 64, 66, 62])];
  const { matches } = matchPassages(notes, { t0: 0, t1: 2, midiLo: 59, midiHi: 65 });
  assert.equal(matches[0].start, 8);
  assert.equal(matches[0].transpose, 2);
});

test('evaluate + assign label sharp/flat/missed and tolerance changes labels', () => {
  const seg = { start: 10, end: 12 };
  const ref = [{ start: 10, end: 10.5, midi: 60 }, { start: 10.5, end: 11, midi: 62 }, { start: 11, end: 11.5, midi: 64 }];
  const midi = [];
  for (let i = 0; i < 75; i++) { const t = i * 0.02; midi.push(t < 0.5 ? 60.3 : t < 1 ? 73.9 : t < 1.5 ? null : null); }
  const ev = evaluateTake(ref, { t0: 0, hop: 0.02, midi }, seg, 50);
  const fb = { refNotes: ref, frames: ev.frames };
  const labels = assignLabels(fb, ev.evaluation).map((l) => l.label);
  assert.deepEqual(labels, ['on-pitch', 'on-pitch', 'missed']); // 73.9 vs 62 folds to -10 cents
  const strict = assignLabels(fb, { toleranceCents: 20 }).map((l) => l.label);
  assert.deepEqual(strict, ['sharp', 'on-pitch', 'missed']);
  assert.ok(scoreAt(ev.frames, 50) > scoreAt(ev.frames, 5));
});

test('foldedCents folds octaves', () => {
  assert.equal(Math.round(foldedCents(72.1, 60)), 10);
  assert.equal(Math.round(foldedCents(59.5, 60)), -50);
});

test('selectNotes uses note centres', () => {
  assert.equal(selectNotes([{ start: 0.9, end: 1.3, midi: 60 }], { start: 1, end: 2 }).length, 1);
});

test('yin and segmentation on a synthetic tone', () => {
  const sr = 16000;
  const pcm = new Float32Array(sr * 3);
  for (let i = sr * 0.5; i < sr * 1.5; i++) pcm[i] = 0.3 * Math.sin((2 * Math.PI * 220 * i) / sr);
  for (let i = sr * 2; i < sr * 2.6; i++) pcm[i] = 0.3 * Math.sin((2 * Math.PI * 330 * i) / sr);
  const segs = extractSegments(pcm, sr);
  assert.equal(segs.length, 2);
  const r = yin(pcm, sr, 0.6, 1.4);
  const voiced = r.hz.filter((h) => h > 0);
  assert.ok(voiced.length > 30);
  assert.ok(Math.abs(voiced[10] - 220) < 2, `got ${voiced[10]}`);
});
