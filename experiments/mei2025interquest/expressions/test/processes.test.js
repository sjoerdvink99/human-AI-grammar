// Walks through all five processes with the mock model provider and a stubbed web search.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MODEL_PROVIDER = 'mock';
process.env.WEB_FETCHER = 'fetch';
process.env.DATA_FILE = join(mkdtempSync(join(tmpdir(), 'sysx-')), 'state.json');

const PAGE = '<html><head><title>Good Jacket</title></head><body><p>Excellent durability for the price, with recycled materials and a long warranty.</p></body></html>';
const target = 'https://shop.example/jacket';
const SERP = `<div class="snippet" data-type="web"><a href="/go/v1/x"><div class="title">Good Jacket</div></a><div class="snippet-url">https://shop.example › jacket</div><div class="content">snip</div></div>`;
globalThis.fetch = async (url) => ({ ok: true, status: 200, text: async () => (String(url).includes('search.brave.com') ? SERP : PAGE) });

let app, server, base;
before(async () => {
  ({ app } = await import('../server/index.js'));
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

const http = (await import('node:http'));
function post(path, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' } }, (res) => {
      let s = ''; res.on('data', (d) => (s += d)); res.on('end', () => resolve({ status: res.statusCode, text: s }));
    });
    req.on('error', reject); req.end(JSON.stringify(body));
  });
}
const events = (text) => text.trim().split('\n').map((l) => JSON.parse(l));
const byId = (evs, id) => evs.find((e) => e.id === id)?.data;

test('processes 1–5 run end to end', async () => {
  // Process 1
  let r = events((await post('/api/onboarding', { selections: { budget: ['Best value for money'], priorities: ['Durability', 'Not an option'] } })).text);
  assert.ok(r.at(-1).done, JSON.stringify(r.at(-1)));
  assert.equal(byId(r, 'initial_preferences_1').length, 2, 'invalid options are dropped');
  assert.equal(byId(r, 'user_knowledge_1').length, 2);

  // Process 2
  r = events((await post('/api/search', { query: 'rain jacket for cycling' })).text);
  assert.ok(r.at(-1).done, JSON.stringify(r.at(-1)));
  const sessionId = r[0].data.sessionId;
  assert.equal(byId(r, 'search_task_1').query, 'rain jacket for cycling');
  assert.ok(byId(r, 'related_tasks_1').length > 0);
  assert.deepEqual(byId(r, 'inferred_interests_1'), ['long warranty', 'recycled materials']);
  const table = byId(r, 'results_table_1');
  assert.equal(table.rows.length, 1);
  assert.ok(table.rows[0].cells['recycled materials']);

  // Process 3
  r = events((await post(`/api/session/${sessionId}/clarify`, {})).text);
  assert.ok(r.at(-1).done, JSON.stringify(r.at(-1)));
  assert.deepEqual(byId(r, 'entropy_scores_1'), [0.469, 1]);
  assert.equal(byId(r, 'question_target_1').attribute, 'colour');
  const cq = byId(r, 'clarification_question_1');
  let a = await post(`/api/session/${sessionId}/clarify/${cq.roundId}/answer`, { selected: ['Dark'], text: '' });
  assert.equal(a.status, 200, a.text);
  assert.equal(JSON.parse(a.text).version, 2);

  // Process 4
  r = events((await post(`/api/session/${sessionId}/explore`, {})).text);
  const eq = byId(r, 'exploratory_question_1');
  a = await post(`/api/session/${sessionId}/explore/${eq.roundId}/answer`, { selected: [], text: 'I commute 10km daily' });
  assert.equal(JSON.parse(a.text).diff.added.length, 1);

  // Process 5
  r = events((await post(`/api/session/${sessionId}/feedback`, { overall: 4, comment: 'good', itemRatings: { [table.rows[0].id]: 'up' } })).text);
  assert.ok(r.at(-1).done, JSON.stringify(r.at(-1)));
  assert.equal(byId(r, 'adopted_knowledge_1').adopted.length, 1);
  assert.equal(byId(r, 'user_knowledge_4').added.length, 1);

  server.close();
});
