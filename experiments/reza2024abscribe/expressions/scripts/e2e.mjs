// Browser walkthrough of all seven processes. Requires `playwright` resolvable from the cwd:
//   (cd <dir with playwright installed> && node --input-type=module < scripts/e2e.mjs)
// Set E2E_URL (default http://localhost:5173/) and optionally CHROME_PATH.
import { chromium } from 'playwright';
const url = process.env.E2E_URL || 'http://localhost:5173/';
const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
await p.goto(url);
await p.evaluate(() => localStorage.clear()); await p.reload();
const log = (...a) => console.log('✓', ...a);

await p.click('#editor'); await p.keyboard.type('Remote teams often drift apart. Meetings feel transactional.');
// P1 specify -> generate~ -> modify prompt (loop)
await p.fill('#draft-prompt', 'Write one sentence on why rituals help.');
await p.click('#draft-generate');
await p.waitForSelector('#draft-candidate-wrap:not([hidden])', { timeout: 120000 });
log('P1 generate:', await p.textContent('#draft-candidate'));
await p.fill('#draft-prompt', 'Write one short sentence on Friday demos.');
await p.click('#draft-generate');
await p.waitForFunction(() => document.querySelectorAll('#draft-rounds li').length === 2, null, { timeout: 120000 });
log('P1 loop: 2 rounds kept, button =', await p.textContent('#draft-generate'));
// P2 select -> compose
await p.click('#draft-insert');
log('P2 compose: doc =', await p.textContent('#editor'));
// P3 select -> modify -> expand -> human modify
await p.evaluate(() => {
  const ed = document.getElementById('editor'); const t = ed.firstChild; const i = t.nodeValue.indexOf('Meetings');
  const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 'Meetings feel transactional.'.length);
  getSelection().removeAllRanges(); getSelection().addRange(r);
});
await p.click('#make-field');
log('P3 field created; cards =', await p.locator('#var-list .card').count(), '; field text =', await p.textContent('.field'));
await p.locator('#var-list textarea').nth(1).fill('Calls feel like status reports.');
// P4 select -> modify
await p.locator('#var-list .card').nth(1).locator('[data-a=use]').click();
log('P4 chosen; field text =', await p.textContent('.field'));
// P5 select -> specify -> modify~ -> compose -> generate label~ -> compose modifier
await p.locator('#var-list .card').nth(0).locator('[data-a=target]').click();
await p.fill('#modifier-instruction', 'make it more vivid and emotional');
await p.click('#modifier-run');
await p.waitForSelector('#modifier-buttons .mod-btn', { timeout: 180000 });
log('P5 cards =', await p.locator('#var-list .card:not(.pending)').count(), '; new =', await p.locator('#var-list textarea').nth(2).inputValue(), '; modifier =', await p.textContent('.mod-btn'));
// P6 select -> modify~ with saved modifier -> compose
await p.locator('#var-list .card').nth(1).locator('[data-a=target]').click();
await p.click('.mod-btn');
await p.waitForFunction(() => document.querySelectorAll('#var-list .card:not(.pending)').length === 4, null, { timeout: 120000 });
log('P6 new variation =', await p.locator('#var-list textarea').nth(3).inputValue());
// P7 modify modifier
await p.locator('#modifier-library input').fill('Vivid');
log('P7 button label now =', await p.textContent('.mod-btn'));
await p.reload();
log('reload: fields =', await p.locator('.field').count(), 'modifiers =', await p.locator('#modifier-library li').count());
await p.click('.field');
if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT });
await b.close();
