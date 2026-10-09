process.env.MOCK_MODEL = '1';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeSvg, validateThemes, outputs, ValidationError } from '../server/schemas.js';
import { parseJsonLoose } from '../server/llm.js';
import { composeBook } from '../public/compose.js';

const { default: app } = await import('../server/index.js');
const server = app.listen(0);
const base = `http://localhost:${server.address().port}`;
const post = async (url, body) => {
  const r = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json() };
};
test.after(() => server.close());

test('sanitizeSvg strips scripts, handlers and external refs', () => {
  const s = sanitizeSvg('junk <svg viewBox="0 0 1 1"><script>alert(1)</script><rect onclick="x()" href="http://evil"/></svg> tail');
  assert.ok(s.startsWith('<svg xmlns='));
  assert.ok(!/script|onclick|evil/.test(s));
});
test('themes outside the fixed set are rejected', () => {
  assert.deepEqual(validateThemes(['courage', 'courage']), ['courage']);
  assert.throws(() => validateThemes(['dragons']), ValidationError);
});
test('page prompts must match page count', () => {
  assert.throws(() => outputs.page_prompts({ prompts: ['a'] }, 2), ValidationError);
});
test('parseJsonLoose tolerates fences', () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
});
test('composeBook pairs pages with images', () => {
  const b = composeBook(['one', 'two'], [{ svg: '<svg/>' }, { svg: '<svg/>' }]);
  assert.equal(b.pages.length, 2);
  assert.match(b.html, /one/);
  assert.throws(() => composeBook(['one'], []));
});

test('full walk through all five processes (mock model)', async () => {
  // Process 1
  const seed = await post('/api/adapt', { sourceText: 'We found a snail.' });
  assert.equal(seed.status, 200);
  const el = await post('/api/extract', { storySeed: seed.body.storySeed });
  assert.ok(el.body.elements.length >= 3);
  // Process 2
  const st = { storySeed: seed.body.storySeed, themes: ['kindness'] };
  const ideas = await post('/api/ideas', { ...st, pickedElements: el.body.elements.slice(0, 2), hero: 'Pip', setting: 'garden' });
  assert.equal(ideas.body.ideas.length, 3);
  const bad = await post('/api/ideas', { ...st, themes: ['dragons'], pickedElements: ['x'], hero: 'a', setting: 'b' });
  assert.equal(bad.status, 422);
  const outline = await post('/api/outline', { ...st, pickedIdeas: [ideas.body.ideas[0]], direction: 'gentle' });
  const ip = await post('/api/image-prompt', { ...st, direction: 'gentle', outline: outline.body });
  const im = await post('/api/illustrate', { imagePrompt: ip.body.imagePrompt });
  assert.match(im.body.svg, /^<svg/);
  // Process 3
  const rev = await post('/api/revise-prompt', { imagePrompt: ip.body.imagePrompt, images: [im.body], feedback: 'bigger eyes' });
  assert.ok(rev.body.imagePrompt);
  // Process 4
  const story = await post('/api/story', { ...st, chosenImage: im.body, direction: 'gentle', outline: outline.body });
  assert.ok(story.body.paragraphs.length >= 3);
  // Process 5
  const pages = await post('/api/pages', { story: story.body });
  const pp = await post('/api/page-prompts', { pages: pages.body.pages });
  assert.equal(pp.body.prompts.length, pages.body.pages.length);
});
