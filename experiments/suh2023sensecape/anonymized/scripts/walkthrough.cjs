// End-to-end walkthrough of every process in design.json against a running app.
// Usage: NODE_PATH=<dir with playwright>/node_modules CHROME=<chrome path> node scripts/walkthrough.cjs
const { chromium } = require('playwright');
const OUT = process.env.SHOTS ?? '/tmp';
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png` });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const URL = process.env.APP_URL ?? 'http://localhost:8787';

(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME });
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  p.on('pageerror', (e) => log('PAGEERROR', e.message));
  p.on('console', (m) => m.type() === 'error' && log('CONSOLE', m.text()));
  await p.goto(URL);
  await p.evaluate(() => localStorage.clear());
  await p.reload();

  // P1
  await p.fill('.composer textarea', 'How do vaccines train the immune system?');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.card.kind-prompt');
  log('P1 ok');

  // P2 (select node + Ask)
  await p.click('.card.kind-prompt .text');
  await p.click('.toolbar >> text=Ask');
  await p.waitForSelector('.card.kind-response .text', { timeout: 120000 });
  log('P2 ok');
  // P7
  await p.waitForSelector('.card.kind-response .levels', { timeout: 120000 });
  log('P7 ok');
  // P8
  await p.$eval('.detail input', (el) => {
    const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    s.call(el, '0');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  log('P8 keywords:', await p.textContent('.card.kind-response .text'));
  // P9
  await p.click('.card.kind-response .levels button:has-text("S")');
  await p.waitForSelector('.card.kind-response .text.level-summary');
  log('P9 summary:', await p.textContent('.card.kind-response .text'));
  await p.click('.card.kind-response .levels button:has-text("F")');
  await shot(p, '1-answer');

  // P10: select a word inside the answer
  await p.evaluate(() => {
    const el = document.querySelector('.card.kind-response .text');
    const node = el.firstChild;
    const txt = node.textContent;
    const word = txt.match(/\b[a-z]{7,}\b/)?.[0] ?? txt.slice(0, 8);
    const i = txt.indexOf(word);
    const r = document.createRange();
    r.setStart(node, i);
    r.setEnd(node, i + word.length);
    const s = window.getSelection();
    s.removeAllRanges();
    s.addRange(r);
    el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  });
  await p.click('.extract');
  await p.waitForSelector('.card.kind-concept');
  log('P10 concept:', await p.textContent('.card.kind-concept .text'));

  // P11
  await p.click('.card.kind-concept .text');
  await p.click('.toolbar >> text=Explain');
  await p.waitForFunction(() => document.querySelectorAll('.card.kind-response:not(.pending)').length >= 2, null, { timeout: 120000 });
  log('P11 ok');

  // P6
  await p.click('.card.kind-response >> text=Ask about this answer');
  await p.fill('.thread input', 'Give me a one-line analogy.');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.thread .turn .a:not(:has(.spinner))', { timeout: 120000 });
  log('P6 reply:', (await p.textContent('.thread .turn .a')).slice(0, 100));

  // P3, P4, P5 on the prompt node
  for (const action of ['Subtopics', 'Questions', 'Elaborate']) {
    await p.click('.card.kind-prompt .text');
    await p.click(`.toolbar >> text=${action}`);
  }
  await p.waitForFunction(() => !document.querySelector('.card.pending'), null, { timeout: 180000 });
  log(
    'P3/P4/P5 counts',
    await p.$$eval('.card.kind-subtopic', (x) => x.length),
    await p.$$eval('.card.kind-question', (x) => x.length),
    await p.$$eval('.card.kind-response', (x) => x.length),
  );
  const errs = await p.$$eval('.card .error', (x) => x.map((e) => e.textContent));
  if (errs.length) log('ERRORS', errs);

  // P14
  await p.click('text=Suggest title');
  await p.waitForFunction(() => document.querySelector('h1').textContent !== 'Untitled canvas', null, { timeout: 120000 });
  log('P14 title:', await p.textContent('h1'));
  await p.click('.react-flow__controls-fitview').catch(() => {});
  await shot(p, '2-canvas');

  // P15 dive into first subtopic
  await p.click('.card.kind-subtopic .text', { force: true });
  await p.click('.toolbar >> text=Dive in');
  await p.waitForSelector('.pane.child');
  await p.waitForFunction(() => document.querySelectorAll('.pane.child .card.kind-subtopic').length > 0, null, { timeout: 120000 });
  log('P15 child subtopics:', await p.$$eval('.pane.child .card.kind-subtopic', (x) => x.length));

  // P21: shift-drag box select in the left pane, copy, click in right pane
  const left = await p.$('.pane:not(.child) .react-flow__pane');
  const box = await left.boundingBox();
  await p.keyboard.down('Shift');
  await p.mouse.move(box.x + 5, box.y + 5);
  await p.mouse.down();
  await p.mouse.move(box.x + box.width - 5, box.y + box.height - 5, { steps: 10 });
  await p.mouse.up();
  await p.keyboard.up('Shift');
  log('P21 button:', await p.textContent('.pane-bar button:has-text("Copy")'));
  const before = await p.$$eval('.pane.child .card', (x) => x.length);
  await p.click('.pane-bar button:has-text("Copy")');
  const right = await (await p.$('.pane.child .react-flow__pane')).boundingBox();
  await p.mouse.click(right.x + right.width / 2, right.y + 40);
  await p.waitForTimeout(500);
  log('P21 child nodes', before, '->', await p.$$eval('.pane.child .card', (x) => x.length));
  await shot(p, '3-split');

  // P12 drag a node
  await p.mouse.click(box.x + 3, box.y + 3); // clear selection
  const card = await p.$('.pane:not(.child) .card.kind-prompt');
  const cb = await card.boundingBox();
  await p.mouse.move(cb.x + 40, cb.y + 8);
  await p.mouse.down();
  await p.mouse.move(cb.x + 140, cb.y + 60, { steps: 8 });
  await p.mouse.up();
  const cb2 = await card.boundingBox();
  log('P12 moved by', Math.round(cb2.x - cb.x), Math.round(cb2.y - cb.y));

  // P13: delete + edit
  const qCount = await p.$$eval('.pane:not(.child) .card.kind-question', (x) => x.length);
  await p.click('.pane:not(.child) .card.kind-question .text');
  await p.keyboard.press('Backspace');
  log('P13 delete questions', qCount, '->', await p.$$eval('.pane:not(.child) .card.kind-question', (x) => x.length));
  await p.dblclick('.pane:not(.child) .card.kind-prompt .text');
  await p.fill('.card textarea.edit', 'How do mRNA vaccines train the immune system?');
  log('P13 draft:', await p.inputValue('.card textarea.edit'));
  await p.keyboard.press('Meta+Enter');
  await p.waitForTimeout(300);
  log('P13 edited:', await p.textContent('.pane:not(.child) .card.kind-prompt .text'));

  // hierarchy
  const rows = () => p.$$eval('.hrow', (x) => x.map((e) => `${e.style.paddingLeft}:${e.querySelector('.htitle').textContent}`));
  log('tree', await rows());
  await p.click('.hrow >> nth=0');
  await p.fill('.panel form input', 'Herd immunity'); // P16
  await p.click('text=Add sub-canvas');
  log('P16', await rows());
  await p.click('.hrow:has-text("Herd immunity")');
  await p.click('text=Suggest broader topic'); // P17
  await p.waitForFunction(() => !document.body.textContent.includes('Thinking…'), null, { timeout: 120000 });
  log('P17', await rows());
  await p.click('.hrow:has-text("Herd immunity")'); // deselect
  await p.fill('input[placeholder="Topic"]', 'Epidemiology');
  await p.click('text=New root'); // P18
  await p.fill('input[placeholder="Topic"]', 'Public health');
  await p.click('text=New top level'); // P19
  await p.fill('input[placeholder^="Add under"]', 'Vaccine policy');
  await p.click('.panel form button:has-text("Add")'); // P20
  log('P18-20', await rows());
  p.once('dialog', (d) => d.accept());
  await p.click('.hrow:has-text("Epidemiology")');
  await p.click('text=Delete canvas'); // P22
  log('P22', await rows());
  await shot(p, '4-hierarchy');

  await p.reload();
  log('after reload', (await rows()).length, 'canvases,', await p.$$eval('.card', (x) => x.length), 'cards');
  await b.close();
})().catch((e) => {
  console.error('FAILED', e.message);
  process.exit(1);
});
