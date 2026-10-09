// Smoke test of the front end in jsdom against the mock backend: walks process 1–4 through the UI.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { JSDOM } from 'jsdom';

process.env.MODEL_PROVIDER = 'mock';
process.env.EXAMPLES_FILE = path.join(os.tmpdir(), `systemx-ui-${Date.now()}.json`);
const { createApp } = await import('../server.js');
const server = createApp().listen(0);
const base = `http://localhost:${server.address().port}/`;
test.after(() => server.close());

const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));

test('UI walkthrough', async () => {
  const errors = [];
  const vc = new (await import('jsdom')).VirtualConsole();
  vc.on('jsdomError', (e) => errors.push(e.message));
  const dom = await JSDOM.fromURL(base, { runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(new URL(u, base), o);
  w.confirm = () => true;
  w.scrollTo = () => {};
  await new Promise((r) => w.addEventListener('load', r));
  await wait(200);
  const $ = (s) => w.document.querySelector(s);
  const click = async (s) => { const el = $(s); assert.ok(el, `missing ${s}`); el.click(); await wait(); };
  const type = (s, v) => { const el = $(s); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };

  type('#topics', 'JOIN, GROUP BY');
  await click('[data-action="suggest-contexts"]');
  assert.equal(w.document.querySelectorAll('.candidate').length, 3);
  await click('[data-select-context="0"]');
  await click('[data-action="evaluate-context"]');
  assert.ok($('.feedback'));
  type('#context', $('#context').value + ' Loans have due dates.');
  await click('[data-action="evaluate-context"]'); // process 3 loop
  assert.match($('.feedback-list').textContent, /Earlier feedback/);
  await click('[data-action="next"]');
  await click('[data-action="suggest-problems"]');
  await click('[data-select-problem="0"]');
  await click('[data-action="next"]');
  await click('[data-action="gen-schemas"]');
  type('[data-col="0:1:name"]', 'full_name');
  await click('[data-action="gen-samples"]');
  assert.match($('.samples').textContent, /full_name/);
  await click('[data-action="next"]');
  type('#sql', 'SELECT m.full_name FROM members m JOIN loans l ON l.member_id = m.member_id');
  await click('[data-action="check-sql"]');
  assert.match($('.badge').textContent, /needs revision/);
  type('#sql', $('#sql').value + ' GROUP BY m.full_name');
  await click('[data-action="check-sql"]'); // process 4 recheck
  assert.match($('.badge').textContent, /accepted/);
  await click('[data-action="next"]');
  await click('[data-action="add-step"]');
  type('[data-step="0:explanation"]', 'Join members with loans');
  type('[data-step="0:snippet"]', 'JOIN loans l ON l.member_id = m.member_id');
  await click('[data-action="compose"]');
  assert.match($('.worked-example').textContent, /published/);
  await click('#peer-toggle');
  await wait(100);
  assert.ok(w.document.querySelector('.topic-card'));
  await click('[data-peer]'); // process 2
  await wait(100);
  assert.ok($('.peer-detail'));
  assert.deepEqual(errors, []);
});
