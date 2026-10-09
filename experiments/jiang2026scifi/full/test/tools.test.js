import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadTropeDatabase, TropeIndex, matchSeedTrope, matchAdditiveTropes } from '../server/tropes.js';
import { extractConsistencyFrame } from '../server/consistencyFrame.js';
import { exampleCanvas, createCanvas, addBlock, addLink, linkProblem } from '../public/canvasModel.js';
import { runConsistencyLoop, validateAssessment, normalizeStorylineSettings } from '../server/storyline.js';
import { validateInspirations, normalizeSettings, generateCombinationInspirations } from '../server/novelty.js';
import { providers } from '../server/llm.js';

const db = loadTropeDatabase();
const index = new TropeIndex(db);

test('trope database rows are complete and unique', () => {
  assert.ok(db.length >= 50);
  assert.equal(new Set(db.map((t) => t.id)).size, db.length);
});

test('seed trope match finds the closest trope', () => {
  const { seedTrope } = matchSeedTrope(index, { kind: 'world', title: 'Desert world', text: 'A planet of sand where water is precious' });
  assert.equal(seedTrope.name, 'Desert Planet');
  const tl = matchSeedTrope(index, { kind: 'world', title: 'Tidally locked moon', text: 'eternal day and night, twilight band' });
  assert.equal(tl.seedTrope.name, 'Tidally Locked Planet');
});

test('additive trope is moderately similar: not the nearest, not the seed', () => {
  const seed = db.find((t) => t.name === 'Generation Ship');
  const { additiveTrope, candidates } = matchAdditiveTropes(index, seed);
  assert.notEqual(additiveTrope.id, seed.id);
  const all = db.filter((t) => t.id !== seed.id)
    .map((t) => ({ t, s: TropeIndex.cosine(index.vectors[db.indexOf(seed)], index.vectors[db.indexOf(t)]) }))
    .sort((a, b) => b.s - a.s);
  assert.notEqual(additiveTrope.id, all[0].t.id, 'should skip the most similar trope');
  assert.ok(candidates.length >= 3);
  const withCat = matchAdditiveTropes(index, seed, { categories: ['Economy'] });
  if (withCat.candidates.some((c) => c.category === 'Economy')) assert.equal(withCat.additiveTrope.category, 'Economy');
});

test('consistency frame collects linked worldbuilding and the timeline', () => {
  const f = extractConsistencyFrame(exampleCanvas(), 's2');
  assert.deepEqual(f.worldbuilding.map((b) => b.id).sort(), ['w1', 'w2', 'w3']);
  assert.deepEqual(f.preceding.map((b) => b.id), ['s1']);
  assert.deepEqual(f.following.map((b) => b.id), ['s3']);
  assert.throws(() => extractConsistencyFrame(exampleCanvas(), 'w1'), /storyline/);
});

test('canvas link rules', () => {
  const c = createCanvas();
  const w = addBlock(c, 'world', {});
  const a = addBlock(c, 'story', {});
  const b = addBlock(c, 'story', {});
  assert.match(linkProblem(c, w.id, a.id, 'temporal'), /storyline/);
  assert.match(linkProblem(c, a.id, b.id, 'internal'), /internal/);
  addLink(c, a.id, b.id, 'temporal');
  assert.match(linkProblem(c, b.id, a.id, 'temporal'), /loop/);
  assert.equal(linkProblem(c, w.id, a.id, 'internal'), null);
});

test('inspirations are validated against requested categories', () => {
  const s = normalizeSettings({ categories: ['Economy', 'Bogus'], requirements: ' x ' });
  assert.deepEqual(s.categories, ['Economy']);
  const out = validateInspirations([
    { title: 'A', category: 'Economy', description: 'd', combines: 'c' },
    { title: 'B', category: 'Species', description: 'd' },
    { title: '', category: 'Economy', description: 'd' },
  ], s, 'combines');
  assert.equal(out.length, 1);
  assert.throws(() => validateInspirations([{ title: 'B', category: 'Species', description: 'd' }], s, 'combines'));
});

test('assessment validation requires every candidate and clamps to 1-7', () => {
  const a = validateAssessment([{ index: 0, internal: 9, temporal: 0, internalJustification: 'i', temporalJustification: 't' }], 1);
  assert.equal(a[0].internal, 7);
  assert.equal(a[0].temporal, 1);
  assert.throws(() => validateAssessment([], 1));
});

test('consistency loop regenerates candidates below 5 until enough pass', async () => {
  const frame = extractConsistencyFrame(exampleCanvas(), 's2');
  let calls = 0;
  const generate = async (_f, _s, n) => { calls++; return Array.from({ length: n }, (_, i) => ({ title: `r${calls}-${i}`, text: 't' })); };
  // first round: one passes, two fail; second round: all pass
  const evaluate = async (_f, _s, cands) => cands.map((c, i) => {
    const good = c.title.startsWith('r2') || i === 0;
    return { internal: good ? 6 : 3, temporal: good ? 5 : 6, internalJustification: '', temporalJustification: '' };
  });
  const events = [];
  const r = await runConsistencyLoop(frame, { count: 3 }, (e) => events.push(e.type), { generate, evaluate });
  assert.equal(calls, 2);
  assert.equal(r.accepted.length, 3);
  assert.equal(r.exhausted, false);
  assert.equal(r.rounds[0].candidates.filter((c) => !c.passed).length, 2);
  assert.ok(events.includes('done'));
});

test('consistency loop stops after max rounds', async () => {
  const frame = extractConsistencyFrame(exampleCanvas(), 's2');
  const r = await runConsistencyLoop(frame, normalizeStorylineSettings({ count: 2 }), () => {}, {
    generate: async (_f, _s, n) => Array.from({ length: n }, () => ({ title: 'x', text: 'y' })),
    evaluate: async (_f, _s, c) => c.map(() => ({ internal: 2, temporal: 2, internalJustification: '', temporalJustification: '' })),
  });
  assert.equal(r.exhausted, true);
  assert.equal(r.rounds.length, 4);
});

test('model steps go through the swappable provider', async () => {
  const original = providers.claudeCli;
  const seen = [];
  providers.claudeCli = async (req) => { seen.push(req); return { inspirations: [{ title: 'T', category: 'Society', description: 'D', combines: 'C' }] }; };
  try {
    const out = await generateCombinationInspirations({ seed: { name: 'a', attributes: ['x'] }, additive: { name: 'b', attributes: ['y'] } }, { categories: ['Society'] });
    assert.equal(out[0].title, 'T');
    assert.equal(seen[0].role, 'model_1');
    assert.deepEqual(seen[0].schema.properties.inspirations.items.properties.category.enum, ['Society']);
  } finally { providers.claudeCli = original; }
});
