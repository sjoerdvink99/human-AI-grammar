import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = await mkdtemp(path.join(os.tmpdir(), 'idea-studio-'));
const { createServer } = await import('../server/index.js');

test('API pipeline: generate -> extract -> visualize, upload -> caption', async () => {
  const server = (await createServer()).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(async (r) => ({ status: r.status, body: await r.json() }));
  try {
    const g = await post('/api/generate', { designInstruction: 'lighthouse poster', scores: [3, 8] });
    assert.equal(g.status, 200); assert.equal(g.body.items.length, 2);
    const e = await post('/api/extract', { descriptions: g.body.items.map((i) => i.description) });
    assert.equal(e.body.keywords.length, 2);
    const v = await post('/api/visualize', { description: g.body.items[0].description, keywords: e.body.keywords[0] });
    const svg = await fetch(base + v.body.url);
    assert.equal(svg.headers.get('content-type'), 'image/svg+xml');
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const u = await post('/api/upload', { dataUrl: png });
    assert.equal(u.status, 200);
    const c = await post('/api/caption', { imageId: u.body.id });
    assert.equal(c.status, 200); assert.ok(c.body.caption);
    assert.equal((await post('/api/caption', { imageId: '../../etc/passwd' })).status, 400);
    assert.equal((await post('/api/caption', { referenceUrl: 'https://example.com/x.jpg' })).status, 400);
    assert.equal((await post('/api/generate', { designInstruction: 'x', scores: [] })).status, 400);
    assert.equal((await fetch(base + '/')).status, 200);
  } finally { server.close(); }
});
