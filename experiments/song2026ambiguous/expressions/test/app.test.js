import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'storyroom-'));
process.env.MODEL_MOCK = '1';
const { sanitizeSvgFragment, validateComposition, buildComposePrompt } = await import('../server/compose.js');
const { extractJson } = await import('../server/model.js');
const { createApp } = await import('../server/index.js');

const imgs = [{ id: 'lib_cat', title: 'Cat', tags: [], width: 200, height: 200 }, { id: 'lib_tree', title: 'Tree', tags: [], width: 200, height: 100 }];

test('sanitizer drops scripts, foreign hrefs and event handlers', () => {
  const out = sanitizeSvgFragment('<rect width="10" onclick="x()" fill="url(http://e)"/><script>alert(1)</script><image href="x"/><circle r="3" fill="url(#g)"><path d="M0 0"/>');
  assert.equal(out, '<rect width="10"/><circle r="3" fill="url(#g)"><path d="M0 0"/></circle>');
  assert.ok(!/script|image|onclick|http/.test(out));
});

test('validation requires every selected picture and keeps aspect ratio', () => {
  assert.throws(() => validateComposition({ placements: [{ imageId: 'lib_cat' }] }, imgs), /missing/);
  const c = validateComposition({ placements: [
    { imageId: 'lib_cat', x: 5000, y: 0, width: 100 }, { imageId: 'lib_tree', width: 400, rotation: 90 }, { imageId: 'bogus' },
  ] }, imgs);
  assert.equal(c.placements.length, 2);
  const tree = c.placements.find(p => p.imageId === 'lib_tree');
  assert.equal(tree.height, 200);
  assert.equal(tree.rotation, 30);
  assert.ok(c.placements.find(p => p.imageId === 'lib_cat').x < 1024);
});

test('prompt is built from room and images only', () => {
  const p = buildComposePrompt({ name: 'R', theme: 'space', participants: ['a'] }, imgs);
  assert.match(p, /lib_cat/); assert.match(p, /space/);
});

test('extractJson tolerates fences', () => {
  assert.deepEqual(extractJson('here:\n```json\n{"a":1}\n```'), { a: 1 });
});

test('full process: room -> select -> compose -> accept -> story', async () => {
  const server = createApp().listen(0);
  const base = `http://localhost:${server.address().port}`;
  const call = async (m, u, body, headers = { 'Content-Type': 'application/json' }) => {
    const r = await fetch(base + u, { method: m, headers, body: body && headers['Content-Type'] === 'application/json' ? JSON.stringify(body) : body });
    return [r.status, await r.json()];
  };
  try {
    let [s, room] = await call('POST', '/api/rooms', { name: 'Test', participants: ['Mia'] });
    assert.equal(s, 201);
    [s] = await call('PUT', `/api/rooms/${room.id}/images`, { imageIds: ['lib_cat'] });
    assert.equal(s, 400);
    [s, room] = await call('PUT', `/api/rooms/${room.id}/images`, { imageIds: ['lib_cat', 'lib_moon', 'lib_castle'] });
    assert.equal(s, 200);
    [s] = await call('POST', `/api/rooms/${room.id}/stories`, Buffer.from('x'), { 'Content-Type': 'audio/webm' });
    assert.equal(s, 409);
    [s, room] = await call('POST', `/api/rooms/${room.id}/compose`);
    assert.equal(s, 200);
    const v = room.compositeVersions[0];
    const svg = await (await fetch(base + v.src)).text();
    assert.match(svg, /data:image\/svg\+xml;base64/);
    assert.equal((svg.match(/<image /g) || []).length, 3);
    [s, room] = await call('POST', `/api/rooms/${room.id}/composite/accept`, { versionId: v.id });
    assert.equal(room.compositeImage, v.id);
    [s, room] = await call('POST', `/api/rooms/${room.id}/stories`, Buffer.from('fakeaudio'), { 'Content-Type': 'audio/webm', 'x-teller': 'Mia', 'x-duration': '12' });
    assert.equal(s, 201);
    assert.equal(room.stories[0].teller, 'Mia');
    [s] = await call('PUT', `/api/rooms/${room.id}/images`, { imageIds: ['lib_cat', 'lib_dog'] });
    assert.equal(s, 409);
  } finally { server.close(); }
});
