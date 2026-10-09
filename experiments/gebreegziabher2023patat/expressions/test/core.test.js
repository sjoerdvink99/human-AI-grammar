const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.WORKSPACE_FILE = path.join(os.tmpdir(), `sx-test-${process.pid}.json`);
const store = require('../server/store');
const P = require('../server/patterns');
const C = require('../server/cluster');
const M = require('../server/model');
const pipe = require('../server/pipeline');
const { extractAll } = require('../server/nlp');

const csv = fs.readFileSync(path.join(__dirname, '..', 'data', 'sample_reviews.csv'), 'utf8');

test('CSV parsing picks the text column and keeps extra columns', () => {
  const t = store.reviewsFromCsv(csv);
  assert.equal(t.rows.length, 40);
  assert.deepEqual(t.columns, ['id', 'text', 'product', 'rating']);
  assert.match(t.rows[0].text, /battery died/);
  const q = store.reviewsFromCsv('review,stars\n"Hello, ""world""",5\n');
  assert.equal(q.rows[0].text, 'Hello, "world"');
});

test('pattern language parses and matches lemma, POS, gap and alternatives', () => {
  const reviews = [{ id: 'a', text: 'The battery died after two days.' }, { id: 'b', text: 'My batteries drained fast.' }];
  const f = extractAll(reviews);
  assert.equal(P.matchPattern('[battery] * [die]|[drain]', reviews, f).length, 2);
  assert.deepEqual(P.matchPattern('battery VERB', reviews, f).map((m) => m.text), ['battery died']);
  assert.throws(() => P.parsePattern('* battery'), P.PatternError);
  assert.throws(() => P.parsePattern('[bad'), P.PatternError);
});

function seed() {
  store.reset({ reviews: store.reviewsFromCsv(csv) });
  const b = pipe.addCode({ name: 'Battery' });
  const s = pipe.addCode({ name: 'Support' });
  for (const r of ['r1', 'r8', 'r21', 'r27']) pipe.assignAnnotation({ reviewId: r, codeId: b.id });
  for (const r of ['r3', 'r9', 'r15', 'r20']) pipe.assignAnnotation({ reviewId: r, codeId: s.id });
  return { b, s };
}

test('process 2 runs end to end through the swappable model provider', async () => {
  const calls = [];
  M.setProvider(async (prompt, { role }) => {
    calls.push(role);
    const ids = [...prompt.matchAll(/^\s+(pp_\S+):/gm)].map((m) => m[1]);
    const codes = [...prompt.matchAll(/^CODE (\S+)/gm)].map((m) => m[1]);
    return JSON.stringify({ codes: Object.fromEntries(codes.map((c) => [c, { bias: -3, weights: Object.fromEntries(ids.map((id) => [id, 5])) }])) });
  });
  const { b } = seed();
  const run = await pipe.runPatternModel();
  assert.equal(run.provider, 'claude-cli');
  assert.deepEqual(calls, ['model_1 train']);
  const st = store.get();
  assert.ok(st.candidatePatterns.items.length > 0);
  assert.ok(st.predictionPatterns.items.some((p) => p.codeId === b.id));
  assert.ok(st.codePredictions.some((p) => p.reviewId === 'r37' && p.codeId === b.id && p.score > 0.5), 'unlabelled battery review predicted');
  assert.ok(st.matchedSpans.some((m) => m.reviewId === 'r37'));
  M.setProvider(null);
});

test('model_1 falls back to local training when the provider fails', async () => {
  M.setProvider(async () => 'not json');
  seed();
  const run = await pipe.runPatternModel();
  assert.equal(run.provider, 'local-fallback');
  assert.ok(run.warning);
  M.setProvider(null);
});

test('processes 4, 5, 6, 7, 10, 11', async () => {
  process.env.MODEL1_PROVIDER = 'local';
  const { b, s } = seed();
  await pipe.runPatternModel();
  // P4
  const r = pipe.patternsFromSpan({ reviewId: 'r23', start: 0, end: 11, codeId: s.id });
  assert.ok(r.generated.length && r.generated.every((g) => g.source === 'span'));
  // P5
  const pp = store.get().predictionPatterns.items.find((p) => p.codeId === b.id);
  const mod = pipe.modifyPredictionPattern({ id: pp.id, pattern: '[battery] * ADJ|ADV' });
  assert.ok(mod.pattern.pinned && mod.revisedMatches.length > 0 && mod.revisedMatches[0].row >= 0);
  // P6
  const ex = pipe.exploreCandidate({ patternId: store.get().candidatePatterns.items[0].id });
  assert.ok(ex.matchingItems.length > 0);
  // P10, P11
  assert.equal(pipe.patternGrouping({ mode: 'by_code' }).groups.length, 40);
  const rk = pipe.rank({ strategy: 'confidence' }).rankedReviews;
  assert.ok(rk[0].topScore >= rk[rk.length - 1].topScore);
  // P7: merge Battery into Support, rename
  await pipe.reviseCodebook({ ops: [{ type: 'merge', codeId: b.id, intoId: s.id }, { type: 'rename', codeId: s.id, name: 'Service & battery' }] });
  const st = store.get();
  assert.equal(st.codebook.version, 2);
  assert.deepEqual(st.codebook.codes.map((c) => c.name), ['Service & battery']);
  assert.ok(st.annotations.items.every((a) => a.codeId === s.id && a.codeName === 'Service & battery'));
  delete process.env.MODEL1_PROVIDER;
});

test('process 7 reassigning a pattern relabels the annotations it matches', async () => {
  process.env.MODEL1_PROVIDER = 'local';
  const { b, s } = seed();
  await pipe.runPatternModel();
  const fresh = pipe.addCode({ name: 'Battery life' });
  const pp = store.get().predictionPatterns.items.find((p) => p.codeId === b.id && /battery/.test(p.pattern));
  await pipe.reviseCodebook({ reassignments: [{ patternId: pp.id, toCodeId: fresh.id }] });
  const moved = store.get().annotations.items.filter((a) => a.codeId === fresh.id);
  assert.ok(moved.length >= 1);
  assert.ok(store.get().annotations.items.every((a) => a.codeId !== s.id || ['r3', 'r9', 'r15', 'r20'].includes(a.reviewId)));
  delete process.env.MODEL1_PROVIDER;
});

test('process 8 and 9 validate model output and tool_3 clusters', async () => {
  seed();
  M.setProvider(async (prompt, { role }) => {
    const ids = [...prompt.matchAll(/^\[(r\d+)\]/gm)].map((m) => m[1]);
    if (role === 'model_2 translate') {
      return '```json\n' + JSON.stringify({ axes: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], vectors: Object.fromEntries(ids.map((id, i) => [id, [i % 2, (i + 1) % 2, 0, 0, 0, 0, 0, 0.5]])) }) + '\n```';
    }
    return JSON.stringify({ groups: [{ label: 'Delivery problems', reviewIds: ids.slice(0, 5) }, { label: 'Other', reviewIds: [...ids.slice(5), 'bogus'] }] });
  });
  const sg = await pipe.semanticGrouping({ mode: 'topic' });
  assert.equal(sg.groups.length, 40);
  assert.ok(new Set(sg.groups.map((g) => g.groupLabel)).size >= 2);
  const pg = await pipe.predictionGrouping({ mode: 'emerging_theme' });
  assert.equal(pg.groups.find((g) => g.reviewId === 'r1').groupLabel, 'Already labelled');
  assert.ok(pg.groups.some((g) => g.groupLabel === 'Delivery problems'));
  await assert.rejects(pipe.semanticGrouping({ mode: 'nope' }));
  M.setProvider(null);
});

test('kmeans separates two obvious clusters', () => {
  const { assignments } = C.kmeans([[0, 0], [0, 0.1], [5, 5], [5.1, 5]], 2);
  assert.equal(assignments[0], assignments[1]);
  assert.notEqual(assignments[0], assignments[2]);
});

test.after(() => { try { fs.unlinkSync(process.env.WORKSPACE_FILE); } catch {} });
