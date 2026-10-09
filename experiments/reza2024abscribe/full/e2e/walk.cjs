// Browser walkthrough of all 7 processes against a running server (npm start).
// Run: NODE_PATH=<dir with playwright>/node_modules CHROME=<chrome path> node e2e/walk.cjs
const { chromium } = require('playwright');
const OUT = process.env.OUT ?? '.';
const log = (...a) => console.log('•', ...a);
(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const p = await b.newPage({ viewport: { width: 1360, height: 860 } });
  p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await p.goto(process.env.URL ?? 'http://localhost:3001');
  await p.evaluate(() => localStorage.clear());
  await p.reload();

  // P1: @ai draft
  await p.click('#editor');
  await p.evaluate(() => {
    const ed = document.querySelector('#editor'); const r = document.createRange();
    r.selectNodeContents(ed); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await p.keyboard.type('@ai write one sentence about autumn in a small town');
  await p.keyboard.press('Enter');
  await p.waitForSelector('.draft-chip');
  await p.waitForSelector('.draft-body.idle', { timeout: 120000 });
  log('P1 draft 1:', await p.textContent('.draft-body'));
  await p.fill('.draft-prompt', 'write one short sentence about winter in a small town');
  await p.click('[data-action=regenerate]');
  await p.waitForSelector('.draft-nav', { timeout: 120000 });
  await p.waitForSelector('.draft-body.idle', { timeout: 120000 });
  log('P1 draft 2:', await p.textContent('.draft-body'), '| nav', await p.textContent('.draft-nav'));
  await p.click('[data-action=prev]');
  log('P1 after prev:', await p.textContent('.draft-nav'), '|', await p.textContent('.draft-old').catch(() => ''));
  const accepted = await p.textContent('.draft-body');
  // P2: accept
  await p.click('[data-action=accept]');
  const docText = await p.textContent('#editor');
  log('P2 accepted inserted:', docText.includes(accepted), '| no draft left:', (await p.$$('.draft-chip')).length === 0);

  // P3: select "Welcome to the editor"
  await p.evaluate(() => {
    const ed = document.querySelector('#editor'); const t = ed.firstChild; const r = document.createRange();
    r.setStart(t, 0); r.setEnd(t, 'Welcome to the editor'.length);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  });
  await p.waitForSelector('#create-variations:not([hidden])');
  await p.click('#create-variations');
  await p.waitForSelector('.var-chip');
  log('P3 chip:', await p.textContent('.var-chip'), '| toolbar visible:', await p.isVisible('#toolbar'));
  await p.click('#toolbar [data-clone]');
  await p.locator('textarea[data-edit]').nth(1).fill('Hello, and welcome to your new editor');
  log('P3 cards:', await p.locator('.card[data-card]').count(), '| chip still original:', await p.textContent('.var-chip'));
  await p.locator('textarea[data-edit]').nth(0).fill('Welcome to the editor!');
  log('P3 original edited, chip:', await p.textContent('.var-chip'));

  // P4: preview & choose via toolbar
  await p.click('.var-chip');
  await p.hover('#toolbar .pill >> nth=1');
  log('P4 hover preview chip:', await p.textContent('.var-chip'), '|', await p.getAttribute('.var-chip', 'class'));
  await p.click('#toolbar .pill >> nth=1');
  await p.mouse.move(5, 5);
  log('P4 chosen chip:', await p.textContent('.var-chip'));
  await p.screenshot({ path: `${OUT}/p4.png` });

  // P5: custom instruction -> variation + command
  await p.click('.card[data-card] >> nth=0'); // target the original
  await p.fill('#instruction', 'Rewrite it in a playful, enthusiastic tone');
  await p.click('#make-command');
  await p.waitForSelector('.mod .cmd', { timeout: 180000 });
  log('P5 cards:', await p.locator('.card[data-card]').count(), '| command label:', await p.textContent('.mod .cmd'));
  log('P5 new alt:', await p.locator('textarea[data-edit]').nth(2).inputValue(), '| chip unchanged:', await p.textContent('.var-chip'));

  // P6: reuse command
  await p.click('.mod .cmd');
  await p.waitForFunction(() => document.querySelectorAll('.card[data-card]').length === 4, null, { timeout: 120000 });
  log('P6 alt:', await p.locator('textarea[data-edit]').nth(3).inputValue());

  // P7: edit command
  await p.click('[data-edit-mod]');
  await p.fill('.mod-edit input[name=label]', 'Playful');
  await p.fill('.mod-edit textarea[name=instruction]', 'Rewrite it playfully, under 10 words');
  await p.click('.mod-edit button[type=submit]');
  log('P7 edited command:', await p.textContent('.mod .cmd'), '|', await p.getAttribute('.mod .cmd', 'title'));

  // persistence
  await p.reload();
  log('reload chips:', await p.locator('.var-chip').count(), '| modifiers stored:',
    await p.evaluate(() => JSON.parse(localStorage.getItem('system-x-state-v1')).modifiers.length));
  await p.click('.var-chip');
  await p.screenshot({ path: `${OUT}/final.png` });
  await b.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
