import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composePrompts, composeSubjectPalette, composeGallery, discardImages,
  composeStyleDescriptionPrompts, composeStyleKnowledgeBase, matchStyles, normalize, sanitizeSvg, cleanList,
} from '../server/tools.js';
import { parseJsonLoose } from '../server/llm.js';

test('composePrompts crosses subjects with styles', () => {
  const p = composePrompts(['flood', 'bridge'], ['watercolor', 'pixel art']);
  assert.equal(p.length, 4);
  assert.deepEqual(p[0], { subject: 'flood', style: 'watercolor', prompt: 'flood, in the style of watercolor' });
});

test('composeSubjectPalette unions and dedupes case-insensitively', () => {
  assert.deepEqual(composeSubjectPalette(['Flood'], ['tense'], ['umbrella', 'flood'], []), ['Flood', 'tense', 'umbrella']);
});

test('composeGallery + discardImages', () => {
  const g = composeGallery({
    keyword_images: [{ id: 'a', subject: 'x', style: 's', prompt: 'p', createdAt: 1 }],
    custom_image: [{ id: 'b', subject: 'y', style: '', prompt: 'q', createdAt: 2 }],
  });
  assert.deepEqual(g.map((r) => r.id), ['b', 'a']);
  assert.equal(g[1].source, 'keyword_images');
  assert.deepEqual(discardImages(g, ['b']).map((r) => r.id), ['a']);
});

test('style knowledge base composition', () => {
  const cat = ['pop art', 'woodcut'];
  assert.equal(composeStyleDescriptionPrompts(cat).length, 2);
  assert.deepEqual(composeStyleKnowledgeBase(cat, ['d1', 'd2'])[1], { name: 'woodcut', description: 'd2' });
  assert.throws(() => composeStyleKnowledgeBase(cat, ['d1']));
});

test('matchStyles ranks the nearest style first', () => {
  const kb = [{ name: 'dark' }, { name: 'bright' }, { name: 'mid' }];
  const emb = [normalize([10, 0, 1]), normalize([0, 10, 1]), normalize([5, 5, 1])];
  const r = matchStyles(kb, emb, normalize([9, 1, 1]), 2);
  assert.equal(r.length, 2);
  assert.equal(r[0].name, 'dark');
  assert.ok(r[0].score > r[1].score);
});

test('sanitizeSvg strips scripts, handlers, external refs', () => {
  const out = sanitizeSvg('here: <svg width="10"><script>alert(1)</script><rect onclick="x()" /><image href="http://evil/x.png"/></svg> done');
  assert.ok(out.startsWith('<svg') && out.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(!/script|onclick|evil/.test(out));
  assert.ok(/viewBox/.test(out));
  assert.throws(() => sanitizeSvg('no image here'));
});

test('cleanList validates model lists', () => {
  assert.deepEqual(cleanList([' Flood ', 'flood', '1. Bridge', 42, '']), ['Flood', 'Bridge']);
  assert.throws(() => cleanList('nope'));
  assert.throws(() => cleanList([]));
});

test('parseJsonLoose handles fences and prose', () => {
  assert.deepEqual(parseJsonLoose('Sure:\n```json\n{"a":[1]}\n```'), { a: [1] });
  assert.deepEqual(parseJsonLoose('x {"b":2} y'), { b: 2 });
});
