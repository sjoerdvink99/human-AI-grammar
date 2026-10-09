import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toEmbedding } from '../server/voice/translate.js';
import { neutralParams, dimensionForRound } from '../server/voice/params.js';
import { validatePlan, planToSayText } from '../server/voice/synthesize.js';
import { readWav, writeWav, processSamples } from '../server/voice/dsp.js';
import { composeSliderChoice, revertConfig } from '../server/compose.js';
import { mergeTags, tagSummary } from '../server/tags.js';
import { aggregateRatings, validateRatingRow } from '../server/ratings.js';
import { extractFactors, eigSym, matchByVisual, matchByProfile } from '../server/analysis.js';
import { extractJson } from '../server/model.js';

let n = 0;
const id = (p) => `${p}_${n++}`;

test('tool_1 translate: embedding is deterministic, 8-dim, bounded', () => {
  const e = toEmbedding({ ...neutralParams(), pitch: 1 });
  assert.equal(e.length, 8);
  assert.deepEqual(e, toEmbedding({ ...neutralParams(), pitch: 1 }));
  assert.ok(e.every((v) => v >= -1 && v <= 1));
  assert.ok(e[0] > toEmbedding(neutralParams())[0]);
});

test('model output validation enforces verbatim sentence and allowed voices', () => {
  const plan = { voice: 'Fred', base_pitch: 50, rate_wpm: 180, segments: [{ text: 'Hello,', pitch_offset: 40, pause_after_ms: 200 }, { text: 'world.' }] };
  const ok = validatePlan(plan, 'Hello, world.', ['Fred']);
  assert.equal(ok.segments[0].emphasis, 'none');
  assert.equal(ok.segments[0].pitch_offset, 25); // clamped
  assert.match(planToSayText(ok), /\[\[pbas 75\]\] Hello,/);
  assert.throws(() => validatePlan(plan, 'Hello there world.', ['Fred']), /verbatim/);
  assert.throws(() => validatePlan(plan, 'Hello, world.', ['Zarvox']), /allowed/);
});

test('extractJson tolerates fences', () => {
  assert.deepEqual(extractJson('Sure:\n```json\n[{"a":"]"}]\n```'), [{ a: ']' }]);
});

test('tool_1 modify: WAV round trip and processing keeps audio finite', () => {
  const samples = new Float32Array(2205).map((_, i) => 0.5 * Math.sin(i / 5));
  const w = readWav(writeWav({ sampleRate: 22050, samples }));
  assert.equal(w.samples.length, 2205);
  const out = processSamples(w, { ...neutralParams(), size: 1, brightness: -1, robotness: 1 });
  assert.ok(out.samples.length > 2205); // larger voice = slower resample
  assert.ok(out.samples.every(Number.isFinite));
});

test('tool_2 compose: slider choice updates the config and keeps history; revert restores', () => {
  const c = { id: 'c', params: neutralParams(), round: 0, history: [] };
  composeSliderChoice(c, { dimension: dimensionForRound(0), value: 0.66 }, { audio: 'a.wav', sentence: 's', plan: {} });
  assert.equal(c.params.pitch, 0.66);
  assert.equal(c.round, 1);
  assert.equal(c.history.length, 1);
  assert.throws(() => composeSliderChoice(c, { dimension: 'pitch', value: 0 }), /round expects/);
  revertConfig(c, 0);
  assert.equal(c.params.pitch, 0);
  assert.equal(c.round, 0);
});

test('tool_2 modify: tags merge, endorse, and are removed after flags', () => {
  const tags = [];
  mergeTags(tags, { kind: 'image', item_id: 'r1', participant: 'a', new_tags: ['Cute', 'shiny'] }, id);
  assert.equal(tags.length, 2);
  const cute = tags.find((t) => t.text === 'cute');
  mergeTags(tags, { kind: 'image', item_id: 'r1', participant: 'b', new_tags: ['cute!'], feedback: [{ tag_id: tags[1].id, flag: true }] }, id);
  assert.deepEqual(cute.endorsed_by, ['b']);
  mergeTags(tags, { kind: 'image', item_id: 'r1', participant: 'c', new_tags: [], feedback: [{ tag_id: tags[1].id, flag: true }] }, id);
  assert.equal(tags[1].status, 'removed');
  // own tags cannot be judged by their author
  mergeTags(tags, { kind: 'image', item_id: 'r1', participant: 'a', feedback: [{ tag_id: cute.id, rating: 1 }] }, id);
  assert.equal(cute.ratings.length, 0);
  assert.deepEqual(tagSummary(tags, 'image').map((s) => s.text), ['cute']);
});

test('tool_2 compose: ratings aggregate to item x attribute means (latest per participant)', () => {
  const attrs = ['warm', 'cold'];
  assert.throws(() => validateRatingRow({ item_id: 'x', attribute: 'warm', value: 9 }, attrs));
  const raw = [
    { participant: 'a', item_id: 'r1', attribute: 'warm', value: 2 },
    { participant: 'a', item_id: 'r1', attribute: 'warm', value: 6 },
    { participant: 'b', item_id: 'r1', attribute: 'warm', value: 4 },
  ];
  const t = aggregateRatings(raw, attrs, ['r1', 'r2']);
  assert.equal(t.rows[0].means.warm, 5);
  assert.equal(t.rows[0].n.warm, 2);
  assert.equal(t.rows[1].means.cold, null);
});

test('tool_3 extract: eigen decomposition and two-factor structure', () => {
  const { values } = eigSym([[2, 1], [1, 2]]);
  assert.ok(Math.abs(values[0] - 3) < 1e-9 && Math.abs(values[1] - 1) < 1e-9);
  // two latent dimensions: a/b load on one, c/d on the other
  const rows = Array.from({ length: 10 }, (_, i) => {
    const f1 = Math.sin(i * 1.3), f2 = Math.cos(i * 2.1);
    return { item_id: `r${i}`, means: { a: 4 + f1, b: 4 + f1 + 0.1 * Math.sin(i), c: 4 + f2, d: 4 - f2 + 0.1 * Math.cos(i * 3) } };
  });
  const f = extractFactors({ attributes: ['a', 'b', 'c', 'd'], rows });
  assert.equal(f.factors.length, 2);
  const la = f.loadings.find((l) => l.attribute === 'a').values.map(Math.abs);
  const lc = f.loadings.find((l) => l.attribute === 'c').values.map(Math.abs);
  assert.notEqual(la.indexOf(Math.max(...la)), lc.indexOf(Math.max(...lc)));
  assert.equal(f.scores.length, 10);
  assert.throws(() => extractFactors({ attributes: ['a'], rows }), /at least/);
});

test('tool_3 match: visual and profile matching rank by similarity', () => {
  const configs = [
    { id: 'v1', robot_id: 'r1', voice: { audio: 'a' } },
    { id: 'v2', robot_id: 'r2', voice: { audio: 'b' } },
    { id: 'v3', robot_id: 'r3', voice: null },
  ];
  const features = { r0: [1, 0, 0, 1], r1: [1, 0, 0, 0.9], r2: [0, 1, 1, 0], r3: [1, 0, 0, 1] };
  const m = matchByVisual('r0', configs, features);
  assert.deepEqual(m.map((x) => x.config.id), ['v1', 'v2']);
  const factors = { factors: [{ id: 'F1' }], scores: [{ item_id: 'r1', values: [1] }, { item_id: 'r2', values: [-1] }] };
  assert.equal(matchByProfile([-0.8], factors, configs)[0].config.id, 'v2');
  assert.throws(() => matchByProfile([1, 2], factors, configs));
});
