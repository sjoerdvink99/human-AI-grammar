// Smoke test: walks every process in a real browser against the running app (real model calls).
// Usage: npm start (or npm run dev) in another terminal, then: node scripts/e2e.mjs [url]
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';

const url = process.argv[2] ?? 'http://localhost:8787';
const cache = `${os.homedir()}/Library/Caches/ms-playwright`;
const local = fs.existsSync(cache) && fs.readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
const executablePath = local ? `${cache}/${local}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing` : undefined;
const browser = await chromium.launch({ executablePath: executablePath && fs.existsSync(executablePath) ? executablePath : undefined });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (n) => page.screenshot({ path: `screenshots/${n}.png` });
fs.mkdirSync('screenshots', { recursive: true });
const ok = (name, cond) => console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`);
const node = (id) => page.locator(`.react-flow__node[data-id="${id}"]`);
const S = (fn, arg) => page.evaluate(fn, arg);
const waitIdle = (id, t = 240000) =>
  page.waitForFunction((id) => { const s = window.sysx.useStore.getState().status[id]; return s && !s.running && s.signature; }, id, { timeout: t });

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.react-flow__node');

// P1: compose (example flow) → generate → records → inspect
await node('p').locator('button.run').click();
await waitIdle('p');
const nRec = await S(() => window.sysx.useStore.getState().records.p.filter((r) => !r.error).length);
ok(`P1 generate: ${nRec} responses`, nRec === 6);
ok('P1 translate: inspect shows responses', (await node('ins').locator('.resp-card').count()) === 6);
// P4: cascade simple evaluator
await waitIdle('se');
ok('P4 tool evaluate cascaded after generate', (await node('se').locator('.eval-results svg').count()) >= 1);
await shot('p1-p4');

// P2: specify inspector settings → re-render
await node('ins').locator('.inspect-controls select').first().selectOption('table');
ok('P2 inspect table layout', (await node('ins').locator('table.resp-table').count()) === 1);

// P5: code eval
await node('ce').locator('button.run').click();
await waitIdle('ce');
ok('P5 code evaluator chart', (await node('ce').locator('.eval-results circle').count()) === 6);
// P9: vis node renders from evaluator
ok('P9 plot renders', (await node('vis').locator('svg circle').count()) === 6);

// P10: modify graph, rerun, previous chart kept
await node('p').locator('textarea.prompt').fill('Tell me one surprising fact about {animal}s in under 15 words.');
ok('stale marker after edit', (await node('p').locator('.stale').count()) === 1);
await node('p').locator('button.run').click();
await waitIdle('p');
await page.waitForFunction(() => (window.sysx.useStore.getState().evalRuns.se ?? []).length >= 2);
ok('P10 previous run kept beside new run', (await node('se').locator('.prev-chart').count()) === 1);
await shot('p10');

// P13: drilldown + select
await node('se').getByText('details').click();
await page.locator('.drill-list tbody tr').first().click();
ok('P13 selection record shown', (await page.locator('.selection-card').count()) === 1);
await shot('p13');
await page.locator('.modal-backdrop').click({ position: { x: 5, y: 5 } });

// P14: table
await node('p').getByText('table', { exact: true }).click();
ok('P14 response table', (await page.locator('.modal .data-table tbody tr').count()) === 6);
await shot('p14');
await page.locator('.modal-backdrop').click({ position: { x: 5, y: 5 } });

// Build remaining processes through the store (equivalent to dragging edges)
await S(() => {
  const st = window.sysx.useStore.getState();
  const add = (kind, x, y, patch) => { const id = st.addNode(kind, { x, y }); window.sysx.useStore.getState().updateData(id, patch); return id; };
  const link = (source, target, targetHandle = 'in') => window.sysx.useStore.getState().onConnect({ source, target, sourceHandle: 'out', targetHandle });
  const ids = {};
  ids.scorer = add('llmscorer', 1150, -300, { criteria: 'How surprising is the fact?' });
  link('p', ids.scorer);
  ids.extract = add('llmextract', 1150, 700, { instruction: 'How many words does the response have?' });
  link('p', ids.extract);
  ids.vis2 = add('vis', 1550, 700, {});
  link(ids.extract, ids.vis2);
  ids.chain = add('prompt', 0, 900, { template: 'Rewrite this as a haiku: {fact}', settings: { models: ['haiku'], n: 1, system: '' } });
  link('p', ids.chain, 'fact');
  ids.chat = add('chat', 0, -500, { template: 'And what about the {animal}?', history: [{ role: 'user', content: 'What is the fastest bird?' }, { role: 'assistant', content: 'The peregrine falcon.' }] });
  link('tf', ids.chat, 'animal');
  ids.tab = add('tabular', -500, 1400, { columns: ['question', 'answer'], rows: [['What is 12*12?', '144'], ['Capital of Japan?', 'Tokyo']] });
  ids.tp = add('prompt', 0, 1400, { template: 'Answer briefly: {question}', settings: { models: ['haiku'], n: 1, system: '' } });
  link(ids.tab, ids.tp, 'question');
  ids.tse = add('simpleeval', 450, 1400, { spec: { operator: 'contains', value: '{#answer}', caseSensitive: false, negate: false } });
  link(ids.tp, ids.tse);
  ids.listp = add('prompt', 0, 2000, { template: 'List three {animal} facts as a bulleted list.', settings: { models: ['haiku'], n: 1, system: '' } });
  link('tf', ids.listp, 'animal');
  ids.split = add('split', 450, 2000, {});
  link(ids.listp, ids.split);
  ids.sp = add('prompt', 800, 2000, { template: 'Is this true? Answer yes or no: {item}', settings: { models: ['haiku'], n: 1, system: '' } });
  link(ids.split, ids.sp, 'item');
  window.__ids = ids;
});
const ids = await S(() => window.__ids);
await page.waitForTimeout(300);
const run = async (id) => { await node(id).locator('button.run').evaluate((b) => b.click()); await waitIdle(id); };

await Promise.all([run(ids.scorer), run(ids.extract), run(ids.chat), run(ids.tp)]);
const ev = (id) => S((id) => (window.sysx.useStore.getState().evalRuns[id] ?? []).at(-1)?.records ?? [], id);
const sc = await ev(ids.scorer);
ok(`P7 model_2 evaluate: ${sc.filter((r) => typeof r.eval.value === 'number').length}/6 scored`, sc.filter((r) => typeof r.eval.value === 'number').length === 6);
const ex = await ev(ids.extract);
ok(`P8 model_2 extract: ${ex.filter((r) => typeof r.eval.value === 'number').length}/6 extracted`, ex.filter((r) => typeof r.eval.value === 'number').length >= 5);
await page.locator('.react-flow__controls-fitview').click();
await page.waitForTimeout(300);
ok('P8/P9 plot from extractor', (await node(ids.vis2).locator('svg circle').count()) >= 5);
const chat = await S((id) => window.sysx.useStore.getState().records[id], ids.chat);
ok(`P3 chat turn: ${chat.length} responses with history`, chat.length === 3 && chat.every((r) => r.history?.length === 2 && !r.error));
await waitIdle(ids.tse);
const tse = await ev(ids.tse);
ok(`P6 table + evaluator vs {#answer}: ${tse.map((r) => r.eval.value).join(',')}`, tse.length === 2);
await run(ids.chain);
const chain = await S((id) => window.sysx.useStore.getState().records[id], ids.chain);
ok(`P11 chained prompt: ${chain.length} responses`, chain.length === 6 && chain.every((r) => !r.error));
await run(ids.listp);
await run(ids.sp);
const sp = await S((id) => window.sysx.useStore.getState().records[id], ids.sp);
ok(`P12 split → prompt: ${sp.length} responses`, sp.length >= 6);
await page.evaluate(() => window.sysx.useStore.setState({ selectedNode: null }));
await page.locator('.react-flow__controls-fitview').click();
await page.waitForTimeout(300);
await shot('all');

ok(`no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`, errors.length === 0);
await browser.close();
