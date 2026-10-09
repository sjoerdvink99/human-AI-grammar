import test from 'node:test';
import assert from 'node:assert/strict';
import { composeStoryPrompt, composeAssetPrompts, composePagePrompts, composeStorybook } from '../server/tools.js';
import { parseJsonOutput, validateConcepts, validatePlan, validateMatches, validateSvg, validatePages, ValidationError } from '../server/schemas.js';
import { renderAlignment } from '../public/views.js';

const plan = validatePlan({
  title: 'Pip and the Puddle', audienceAge: 6, learningGoal: 'Water evaporates when warmed.',
  setting: 'A sunny schoolyard', characters: ['Pip — a curious frog'],
  beats: ['Pip finds a puddle', 'The sun shines and the puddle shrinks', 'Pip learns about evaporation'],
});
const design = { artStyle: 'soft crayon', palette: ['#ffcc00'], characters: [{ name: 'Pip', appearance: 'small green frog' }], settings: [{ name: 'Schoolyard', look: 'grey tarmac' }] };

test('parseJsonOutput handles fences and prose', () => {
  assert.deepEqual(parseJsonOutput('Sure!\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonOutput('here {"a":[1,2]} done'), { a: [1, 2] });
  assert.throws(() => parseJsonOutput('no json'), ValidationError);
});

test('validateConcepts assigns unique ids and rejects empty lists', () => {
  const c = validateConcepts({ topic: 'Water', concepts: [{ name: 'Evaporation', explanation: 'x' }, { name: 'Evaporation', explanation: 'y' }] });
  assert.equal(new Set(c.concepts.map((x) => x.id)).size, 2);
  assert.throws(() => validateConcepts({ topic: 'x', concepts: [] }), ValidationError);
});

test('validatePlan normalises beats and clamps age', () => {
  assert.deepEqual(plan.beats.map((b) => b.id), ['b1', 'b2', 'b3']);
  assert.equal(validatePlan({ ...plan, audienceAge: 40 }).audienceAge, 12);
});

test('composeStoryPrompt includes every beat', () => {
  const p = composeStoryPrompt(plan);
  for (const b of plan.beats) assert.ok(p.includes(b.summary));
});

test('validateMatches keeps only verbatim quotes of known beats', () => {
  const story = 'Pip found a puddle. The sun was hot. The puddle got smaller.';
  const m = validateMatches({ matches: [
    { beatId: 'b1', quotes: ['Pip found a puddle.'] },
    { beatId: 'b2', quotes: ['The puddle got smaller.', 'not in story'] },
    { beatId: 'b9', quotes: ['The sun was hot.'] },
  ] }, story, plan.beats);
  assert.equal(m.length, 2);
  assert.equal(story.slice(m[1].start, m[1].end), 'The puddle got smaller.');
});

test('renderAlignment reports coverage and highlights spans', () => {
  const story = 'Pip found a puddle. The <sun> was hot.';
  const v = renderAlignment(plan, story, [{ beatId: 'b1', quote: 'Pip found a puddle.', start: 0, end: 19 }]);
  assert.equal(v.coverage, 1);
  assert.equal(v.total, 3);
  assert.match(v.storyHtml, /<mark data-beat="b1"/);
  assert.match(v.storyHtml, /&lt;sun&gt;/);
  assert.match(v.chartSvg, /✗ missing/);
});

test('validateSvg strips scripts and handlers', () => {
  const svg = validateSvg('ok <svg viewBox="0 0 1 1" onload="x()"><script>alert(1)</script><rect/></svg> end');
  assert.ok(!/script|onload/.test(svg));
  assert.match(svg, /xmlns=/);
  assert.throws(() => validateSvg('nothing'), ValidationError);
});

test('asset and page prompts and storybook composition', () => {
  const ap = composeAssetPrompts(design);
  assert.deepEqual(ap.map((a) => a.kind), ['character', 'setting']);
  const pages = validatePages({ pages: [
    { text: 'One', scene: 'Pip sits', characters: ['Pip', 'Ghost'], setting: 'Schoolyard' },
    { text: 'Two', scene: 'Sun', characters: [], setting: 'Moon' },
  ] }, design);
  assert.deepEqual(pages[0].characters, ['Pip']);
  assert.equal(pages[1].setting, 'Schoolyard');
  const pp = composePagePrompts(pages, design);
  assert.match(pp[0].prompt, /small green frog/);
  const html = composeStorybook({ title: 'T<', pages, pageImages: [{ page: 1, svg: '<svg xmlns="http://www.w3.org/2000/svg"/>' }] });
  assert.match(html, /data:image\/svg\+xml;base64/);
  assert.match(html, /T&lt;/);
  assert.match(html, /no illustration/);
});
