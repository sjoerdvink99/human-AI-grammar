import { test } from 'node:test';
import assert from 'node:assert/strict';
import { match, compose, orderedScenes, reorderScenes, timeline, translate } from '../shared/tools.mjs';
import { validateEntities, validateSegments, validateRegions, validateEffectChoices } from '../shared/validate.mjs';
import { parseJsonFromText } from '../server/llm.mjs';

const entities = validateEntities({ entities: [
  { name: '2019 bar', kind: 'mark', value: '4.2 million', aliases: ['2019', 'peak'] },
  { name: 'y-axis', kind: 'axis', aliases: ['vertical axis'] },
  { name: 'Europe', kind: 'legend' },
] });
const segments = [
  { id: 's1', text: 'The vertical axis shows sales in millions.' },
  { id: 's2', text: 'Sales peaked in 2019 at 4.2 million.' },
  { id: 's3', text: 'Overall the trend is upward.' },
];

test('validateEntities assigns ids, normalizes kinds, drops duplicates', () => {
  const r = validateEntities({ entities: [{ name: 'A', kind: 'weird' }, { name: 'a' }, { name: '' }] });
  assert.equal(r.length, 1);
  assert.deepEqual(r[0], { id: 'e1', name: 'A', kind: 'other', description: '', value: '', aliases: [] });
  assert.throws(() => validateEntities({ entities: [] }));
});

test('validateSegments enforces faithfulness to the narration', () => {
  const n = 'Sales rose steadily. They peaked in 2019.';
  assert.equal(validateSegments({ segments: [{ text: 'Sales rose steadily.' }, { text: 'They peaked in 2019.' }] }, n).length, 2);
  assert.throws(() => validateSegments({ segments: [{ text: 'Something completely different.' }] }, n), /cover/);
});

test('validateRegions normalizes pixel boxes and fills missing segments with null', () => {
  const r = validateRegions({ regions: [{ segmentId: 's1', box: { x: 100, y: 50, w: 200, h: 100 } }] }, segments, 1000, 500);
  assert.deepEqual(r[0].box, { x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
  assert.equal(r[1].box, null);
});

test('validateEffectChoices keeps library effects only and covers every entity', () => {
  const r = validateEffectChoices({ choices: [{ entityId: 'e1', effect: 'spotlight' }, { entityId: 'e2', effect: 'explode' }] }, entities);
  assert.deepEqual(r.map((c) => c.effect), ['spotlight', 'highlight', 'highlight']);
});

test('tool_1 match links segments to entities by name, alias and value', () => {
  const links = match(entities, segments);
  const pairs = links.map((l) => `${l.segmentId}-${l.entityId}`);
  assert.ok(pairs.includes('s1-e2'));
  assert.ok(pairs.includes('s2-e1'));
  assert.ok(!pairs.some((p) => p.startsWith('s3')));
});

test('tool_2 compose builds ordered scenes with mentions edges', () => {
  const links = match(entities, segments);
  const g = compose(entities, segments, links, { effects: { e1: 'pulse' }, framings: { s2: 'closeup' }, regions: [{ segmentId: 's2', box: { x: 0.5, y: 0.2, w: 0.1, h: 0.5 } }] });
  const scenes = orderedScenes(g);
  assert.deepEqual(scenes.map((s) => s.segmentId), ['s1', 's2', 's3']);
  assert.equal(scenes[1].effect, 'pulse');
  assert.equal(scenes[1].framing, 'closeup');
  assert.equal(scenes[2].effect, 'none');
  assert.ok(g.edges.some((e) => e.type === 'mentions' && e.from === 'scene:s2' && e.to === 'entity:e1'));
  const r = reorderScenes(g, ['scene:s3', 'scene:s1']);
  assert.deepEqual(orderedScenes(r).map((s) => s.segmentId), ['s3', 's1']);
  const tl = timeline(r);
  assert.equal(tl[1].start, tl[0].duration);
});

test('tool_3 translate produces a self-contained player', () => {
  const g = compose(entities, segments, match(entities, segments));
  const html = translate({ graph: g, figure: { dataUrl: 'data:image/png;base64,AAAA' }, title: 'T <x>' });
  assert.match(html, /function drawScene/);
  assert.match(html, /T &lt;x&gt;/);
  assert.equal(html.split('</script>').length, 2, 'exactly one script block');
  // the embedded script must parse
  const script = html.split('<script>')[1].split('</script>')[0];
  assert.doesNotThrow(() => new Function(script));
});

test('parseJsonFromText handles fences and prose', () => {
  assert.deepEqual(parseJsonFromText('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonFromText('{"a":[1,2]}'), { a: [1, 2] });
});
