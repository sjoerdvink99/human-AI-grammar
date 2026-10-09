import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { locateQuote, cosine, cosineMatch, retrieveExemplars } from '../server/tools.js';
import { editScore, renderEvidenceView, renderSimilarityChart } from '../public/tool1.js';

process.env.MOCK_MODEL = '1';
process.env.NODE_ENV = 'test';
process.env.STATE_FILE = path.join(os.tmpdir(), `sysx-${Date.now()}.json`);

test('locateQuote finds exact and whitespace-variant quotes, rejects paraphrase', () => {
  const t = 'We ran a study.\nIt had  twelve participants.';
  assert.deepEqual(locateQuote(t, 'ran a study'), { start: 3, end: 14 });
  assert.ok(locateQuote(t, 'It had twelve participants.'));
  assert.equal(locateQuote(t, 'We did a study'), null);
});

test('cosine match ranks identical vectors first', () => {
  assert.equal(cosine([1, 0], [1, 0]), 1);
  const sims = cosineMatch([1, 0], [[0, 1], [1, 0.1]], [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }]);
  assert.equal(sims[0].docId, 'b');
});

test('tool_3 retrieves exemplars with matching recommendation first', () => {
  const bank = [
    { id: '1', recommendation: 'reject', text: 'baseline missing' },
    { id: '2', recommendation: 'accept', text: 'great study' },
    { id: '3', recommendation: 'accept', text: 'baseline comparison is missing but study is fine' },
  ];
  const out = retrieveExemplars(bank, { strengths: [], weaknesses: ['no baseline comparison'], recommendation: 'accept' }, 2);
  assert.deepEqual(out.map((e) => e.id), ['3', '2']);
});

test('tool_1 editScore and renderers', () => {
  assert.equal(editScore('a b c', 'a b c'), 0);
  assert.equal(editScore('a b c d', 'a x c d'), 0.25);
  const html = renderEvidenceView({ text: 'hello world' }, [{ aspectId: 'a1', start: 0, end: 5 }], 'a1');
  assert.match(html, /<span class="ev-sel">hello<\/span>/);
  assert.match(renderSimilarityChart([{ docId: 'd', title: 'D', score: 0.5 }], 'd'), /<svg/);
});

test('API end-to-end with mocked models', async () => {
  const { default: app } = await import('../server/index.js');
  const server = app.listen(0);
  const base = `http://localhost:${server.address().port}`;
  const j = async (m, u, b) => { const r = await fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) }); return [r.status, await r.json()]; };
  try {
    await j('POST', '/api/analyze');
    let st;
    for (let i = 0; i < 50; i++) { [, st] = await j('GET', '/api/state'); if (st.analysis.status !== 'running') break; await new Promise((r) => setTimeout(r, 20)); }
    assert.equal(st.analysis.status, 'done');
    assert.ok(st.aspects.length > 0);
    for (const e of st.evidence) assert.equal(st.documents.find((d) => d.id === e.docId).text.slice(e.start, e.end), e.quote);
    const [, sim] = await j('POST', '/api/similarity', { passage: 'a passage' });
    assert.equal(sim.similarities.length, st.documents.length);
    const [, ex] = await j('POST', '/api/explain', { docId: 'd1', passage: 'x' });
    assert.ok(ex.explanation);
    const [bad] = await j('PUT', '/api/scores/d1', { c1: 9 });
    assert.equal(bad, 400);
    const [ok] = await j('PUT', '/api/scores/d1', { c1: 4 });
    assert.equal(ok, 200);
    const input = { strengths: ['good'], weaknesses: [], recommendation: 'accept' };
    const [, exm] = await j('POST', '/api/exemplars', input);
    assert.equal(exm.exemplars[0].recommendation, 'accept');
    const [, dr] = await j('POST', '/api/drafts', { ...input, exemplars: exm.exemplars });
    assert.equal(dr.drafts.length, 3);
    const [rej] = await j('POST', '/api/reviews', { docId: 'd1', text: 'x', verdict: 'reject' });
    assert.equal(rej, 400);
    const [acc, fin] = await j('POST', '/api/reviews', { docId: 'd1', text: 'Final', verdict: 'approve' });
    assert.equal(acc, 200); assert.equal(fin.text, 'Final');
  } finally { server.close(); }
});
