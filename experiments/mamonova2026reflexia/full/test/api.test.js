// End-to-end walk through all four processes with MOCK_MODEL=1 and offline metadata.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.MOCK_MODEL = '1';
process.env.OFFLINE_METADATA = '1';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-'));
const { app } = await import('../server.js');

test('processes 1-4 are reachable through the API', async () => {
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}/api`;
  const j = async (p, body) => { const r = await fetch(base + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); return [r.status, await r.json()]; };
  try {
    const fd = new FormData();
    fd.append('file', new Blob([fs.readFileSync('samples/watch-history.json')]), 'watch-history.json');
    fd.append('weeks', '4');
    const { id } = await (await fetch(base + '/analyses', { method: 'POST', body: fd })).json();
    let a;
    for (let i = 0; i < 50; i++) { [, a] = await j(`/analyses/${id}`); if (a.status === 'ready' || a.status === 'error') break; await new Promise(r => setTimeout(r, 50)); }
    assert.equal(a.status, 'ready', a.error);
    assert.ok(a.summary && a.imagePrompt && a.images[0].svg.startsWith('<svg'));

    // process 2
    let [s] = await j(`/analyses/${id}/image/correct`, { correction: 'add more cooking' });
    assert.equal(s, 200);
    [, a] = await j(`/analyses/${id}`);
    assert.equal(a.images.length, 2); assert.equal(a.currentImageVersion, 2);

    // process 3
    let [, r] = await j(`/analyses/${id}/reflection/start`, {});
    assert.equal(r.stage.title, 'Description');
    for (let k = 0; k < 6; k++) {
      [, r] = await j(`/analyses/${id}/reflection/entry`, { text: `entry ${k}` });
      assert.equal(r.phase, 'answer');
      [, r] = await j(`/analyses/${id}/reflection/answer`, { text: `answer ${k}` });
    }
    assert.equal(r.phase, 'summarizing');
    for (let i = 0; i < 50; i++) { [, a] = await j(`/analyses/${id}`); if (a.reflection.phase === 'done') break; await new Promise(r => setTimeout(r, 50)); }
    assert.ok(a.reflection.sessionSummary);
    assert.equal(a.reflection.log.length, 18);

    // process 4
    const [cs, c] = await j(`/analyses/${id}/chat`, { message: 'hi' });
    assert.equal(cs, 200); assert.ok(c.reply);
  } finally { server.close(); }
});
