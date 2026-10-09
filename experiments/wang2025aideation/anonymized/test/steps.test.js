import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  setModelProvider, normalizeSettings, validateKeywords, generatePrompts,
  extractKeywords, renderImage, modifyByReference, modifyByInstruction,
} from '../server/steps.js';
import { sanitizeSvg } from '../server/svg.js';
import { retrieveImages, createLibrary } from '../server/library.js';

test('normalizeSettings clamps r2', () => {
  assert.deepEqual(normalizeSettings({ count: 99, divergence: -1, detail: 'x' }), { count: 6, divergence: 0, detail: 0.5 });
});

test('validateKeywords keeps only verbatim phrases', () => {
  const out = validateKeywords(['A red fox in snow'], [['red fox', 'Snow', 'wolf', 'red fox']]);
  assert.deepEqual(out, [['red fox', 'Snow']]);
});

test('sanitizeSvg strips scripts, handlers and external refs', () => {
  const svg = sanitizeSvg('here: <svg><script>alert(1)</script><rect onclick="x()" width="5"/><image href="http://evil/x.png"/><use href="#a"/></svg> done');
  assert.ok(svg.startsWith('<svg'));
  assert.ok(!/script|onclick|evil/.test(svg));
  assert.ok(svg.includes('href="#a"'));
  assert.ok(svg.includes('viewBox'));
  assert.throws(() => sanitizeSvg('no svg here'));
});

test('retrieveImages ranks by keyword match', () => {
  const items = [
    { id: 'a', prompt: 'a watercolor fox', keywords: ['watercolor'], createdAt: 1 },
    { id: 'b', prompt: 'an oil painting of watercolor paper', keywords: [], createdAt: 2 },
    { id: 'c', prompt: 'a city at night', keywords: ['city'], createdAt: 3 },
  ];
  const r = retrieveImages(items, 'watercolor');
  assert.deepEqual(r.map(x => x.id), ['a', 'b']);
  assert.deepEqual(retrieveImages(items, 'watercolor', { excludeId: 'a' }).map(x => x.id), ['b']);
});

test('library add/retrieve in memory', () => {
  const lib = createLibrary(null);
  lib.add({ svg: '<svg/>', prompt: 'neon city', keywords: ['neon'] });
  assert.equal(lib.retrieve('neon').length, 1);
});

test('model steps use distinct roles and validate output', async () => {
  const calls = [];
  setModelProvider(async ({ role, prompt }) => {
    calls.push(role);
    if (role === 'model_3') return { keywords: [['cat', 'nope'], ['dog']] };
    if (role === 'model_4') return { svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>' };
    return { prompts: ['pa 1', 'pa 1', 'pa 2', 'pa 3', ''] };
  });
  assert.deepEqual((await generatePrompts({ idea: 'x', settings: { count: 2 } })).prompts, ['pa 1', 'pa 2']);
  assert.deepEqual((await extractKeywords({ prompts: ['a cat', 'a dog'] })).keywords, [['cat'], ['dog']]);
  assert.ok((await renderImage({ prompt: 'a cat', keywords: ['cat'] })).svg.startsWith('<svg'));
  await modifyByReference({ prompt: 'a cat', keyword: 'cat', description: 'd', settings: {} });
  await modifyByInstruction({ prompt: 'a cat', instruction: 'blue', settings: {} });
  assert.deepEqual(calls, ['model_2', 'model_3', 'model_4', 'model_5', 'model_6']);
});
