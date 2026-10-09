import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../server/store.js';
import { createApp, ensureDemoProject } from '../server/app.js';
import * as model from '../server/model.js';
import {
  validateChallenges, validateIndicators, validateNeedAssignments, validateRegion, sanitizeSvg, INDICATORS,
} from '../server/schemas.js';

test('challenges are restricted to the fixed category set', () => {
  const out = validateChallenges({ challenges: [
    { category: 'lack of greenery', note: 'a' }, { category: 'Dragons', note: 'b' }, { category: 'Lack of greenery', note: 'dup' },
  ] });
  assert.deepEqual(out, [{ category: 'Lack of greenery', note: 'a' }]);
  assert.throws(() => validateChallenges({ challenges: [{ category: 'Dragons' }] }));
});

test('indicators must cover every indicator with a valid level', () => {
  assert.throws(() => validateIndicators({ indicators: [{ indicator: 'Greenery', level: 'improves' }] }), /missing/);
  const all = INDICATORS.map((i) => ({ indicator: i, level: 'neutral', reason: 'r' }));
  assert.equal(validateIndicators({ indicators: all }).length, INDICATORS.length);
});

test('need assignments are validated against ids and categories', () => {
  assert.deepEqual(validateNeedAssignments({ assignments: [{ id: 'a', categories: ['Play & sport', 'nope'] }] }, ['a']), { a: ['Play & sport'] });
  assert.throws(() => validateNeedAssignments({ assignments: [] }, ['a']));
});

test('region is clamped and must have size', () => {
  assert.deepEqual(validateRegion({ x: 0.5, y: 0.5, w: 0.9, h: 0.2 }), { x: 0.5, y: 0.5, w: 0.5, h: 0.2 });
  assert.throws(() => validateRegion({ x: 0, y: 0, w: 0.001, h: 0.5 }));
});

test('svg sanitiser strips scripts, handlers and external refs', () => {
  const s = sanitizeSvg('junk <svg onload="x()"><script>alert(1)</script><image href="http://evil"/><use href="#a"/></svg> trailing');
  assert.ok(!s.includes('script') && !s.includes('onload') && !s.includes('evil'));
  assert.ok(s.includes('href="#a"'));
});

test('parseJsonReply tolerates fences and prose', () => {
  assert.deepEqual(model.parseJsonReply('Here:\n```json\n{"a":1}\n```'), { a: 1 });
});

// Stub provider: answers each prompt type with valid JSON so the whole flow can run offline.
function stubProvider({ prompt }) {
  if (prompt.includes('Identify the spatial challenges')) return JSON.stringify({ challenges: [{ category: 'Lack of greenery', note: 'no trees' }, { category: 'Car-dominated space', note: 'parking' }] });
  if (prompt.includes('SVG overlay')) return JSON.stringify({ svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="green"/></svg>', summary: 'Added a tree' });
  if (prompt.includes('For EACH indicator')) return JSON.stringify({ indicators: INDICATORS.map((i) => ({ indicator: i, level: 'improves', reason: 'ok' })) });
  if (prompt.includes('improvement suggestions')) return JSON.stringify({ suggestions: ['Add benches', 'Add lights', 'Widen path'] });
  if (prompt.includes('need categories')) {
    const ids = [...prompt.matchAll(/- id (\w+):/g)].map((m) => m[1]);
    return JSON.stringify({ assignments: ids.map((id) => ({ id, categories: ['Nature & greenery'] })) });
  }
  throw new Error(`unexpected prompt: ${prompt.slice(0, 80)}`);
}

test('end-to-end flow through all seven processes (stubbed model)', async () => {
  model.setModelProvider(async (args) => stubProvider(args));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-'));
  const store = new Store(dir);
  await ensureDemoProject(store);
  const server = createApp(store, model).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${method} ${url}: ${data.error}`);
    return data;
  };
  try {
    let s = await call('POST', '/api/sessions', { projectId: 'demo' });
    s = await call('POST', `/api/sessions/${s.id}/challenges`); // P1.1
    assert.equal(s.challenges.length, 2);
    s = await call('PUT', `/api/sessions/${s.id}/ratings`, { ratings: { 'Lack of greenery': 5, 'Car-dominated space': 9 } }); // P1.2
    assert.equal(s.challengeRatings['Car-dominated space'], 5);
    s = await call('POST', `/api/sessions/${s.id}/proposals`, { editRegion: { x: 0.3, y: 0.6, w: 0.5, h: 0.3 }, editPrompt: 'a park' }); // P1.3-5
    assert.equal(s.currentVersion, 1);
    s = await call('POST', `/api/sessions/${s.id}/proposals/1/evaluate`); // P1.6
    s = await call('POST', `/api/sessions/${s.id}/proposals/1/suggestions`); // P1.7
    assert.equal(s.proposals[0].suggestions.length, 3);
    s = await call('POST', `/api/sessions/${s.id}/proposals`, { revision: 'Add benches', baseVersion: 1 }); // P2.1-2
    assert.equal(s.currentVersion, 2);
    assert.equal(s.proposals[1].baseVersion, 1);
    s = await call('POST', `/api/sessions/${s.id}/proposals/2/regenerate`);
    s = await call('PUT', `/api/sessions/${s.id}/current`, { version: 1 }); // P2.5 loop back
    assert.equal(s.currentVersion, 1);
    const sub = await call('POST', '/api/submissions', { sessionId: s.id, title: 'Pocket park', description: 'Trees', author: 'Ann' }); // P3
    const ideas = await call('POST', `/api/submissions/${sub.id}/assign-needs`); // P4.1
    assert.deepEqual(ideas[0].needCategories, ['Nature & greenery']);
    let idea = await call('POST', `/api/submissions/${sub.id}/reactions`, { reaction: 'love', clientId: 'c1' }); // P5
    assert.equal(idea.reactions.c1, 'love');
    idea = await call('POST', `/api/submissions/${sub.id}/comments`, { text: 'Nice', author: 'Bo' }); // P6
    assert.equal(idea.comments.length, 1);
    const png = fs.readFileSync(store.imagePath(idea.versions[0].image)).toString('base64');
    idea = await call('POST', `/api/submissions/${sub.id}/versions`, { imageData: `data:image/png;base64,${png}`, note: 'more trees' }); // P7
    assert.equal(idea.versions.length, 2);
  } finally {
    server.close();
    model.setModelProvider(model.claudeCliProvider);
  }
});
