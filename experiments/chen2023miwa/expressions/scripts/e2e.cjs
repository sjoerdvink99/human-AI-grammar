// End-to-end walkthrough of all six processes. Needs `npm i playwright` (not a project dependency)
// and the production server running on :3001 (`npm run build && npm start`).
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await p.goto('http://localhost:3001/');
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  const f = p.frameLocator('iframe');
  await f.locator('li.book').first().waitFor();
  const waitNav = async (sel) => { await p.waitForTimeout(300); await f.locator(sel).first().waitFor(); };

  await p.click('text=Enter text');
  await f.locator('input[name="q"]').click();
  await p.click('.enter-dialog >> text=Record');
  await p.click('.modes >> text=Click');
  await f.locator('button.search-button').click();
  await waitNav('h1:has-text("space")');
  const scrape = async () => {
    await p.click('text=Scrape text');
    for (const i of [0, 1]) {
      await f.locator('li.book').nth(i).locator('h3.title').click();
      await f.locator('li.book').nth(i).locator('span.price').click();
    }
  };
  await scrape();
  await p.click('.modes >> text=Click');
  await f.locator('a.next').click();
  await waitNav('text=Page 2 of');
  await scrape();
  console.log('ACTIONS rows:', await p.locator('.trace tbody tr').count());
  console.log('DEMO DATA:', (await p.locator('.card:has-text("Scraped during demonstration") .muted').first().innerText()));
  await p.click('text=Generate program from demonstration');
  console.log('SCRIPT:\n' + (await p.locator('pre.script').innerText()));
  console.log('EXPLANATION:\n' + (await p.locator('ol.explanation').innerText()));

  // process 2
  await p.locator('button.entity', { hasText: 'title heading' }).first().click();
  console.log('MATCH:', await p.locator('.match-banner').innerText());
  console.log('highlighted in page:', await f.locator('.__hx-match').count());

  // process 4
  const fieldInputs = p.locator('.trace.editable tbody tr:has(.kind-scrape_text) td:nth-child(5) input');
  const n = await fieldInputs.count();
  for (let i = 0; i < n; i++) { const v = await fieldInputs.nth(i).inputValue(); if (v === 'price') await fieldInputs.nth(i).fill('cost'); }
  await p.click('text=Regenerate program');
  console.log('COMPARE visible:', await p.locator('.compare').isVisible());
  await p.click('text=Accept as version 2');
  console.log('VERSION BAR:', await p.locator('.version-bar').innerText());

  // process 3
  await p.click('text=3 · Debug');
  for (let i = 0; i < 6; i++) await p.click('text=▶︎ Step');
  await p.waitForTimeout(500);
  console.log('STEP RESULT:', (await p.locator('dl.record').innerText()).replace(/\n/g, ' | '));
  console.log('current line:', await p.locator('.script-line.current').innerText());
  console.log('current el in page:', await f.locator('.__hx-current').count());
  await p.click('text=↺ Reset');

  // process 5 + 6
  await p.click('text=4 · Run');
  await p.click('text=Run on all input rows');
  await p.waitForSelector('.status:has-text("Finished")', { timeout: 60000 });
  console.log('RUN:', await p.locator('.status').innerText());
  console.log('ALERTS:', await p.locator('ul.alerts').innerText());
  const cols = await p.locator('.card:has-text("Scraped data") thead').last().innerText();
  console.log('COLS:', cols.replace(/\s+/g, ' '));

  // simulated redesign
  await p.fill('.address-bar input', 'http://localhost:3001/sample/layout?v=2');
  await p.click('.address-bar button');
  await p.waitForTimeout(800);
  await p.click('text=Run on all input rows');
  await p.waitForSelector('.status:has-text("Finished")', { timeout: 60000 });
  console.log('RUN v2:', await p.locator('.status').innerText());
  console.log('ALERTS v2:', await p.locator('ul.alerts').innerText());
  await p.screenshot({ path: './run.png' });
  await p.fill('.address-bar input', 'http://localhost:3001/sample/layout?v=1');
  await p.click('.address-bar button');
  await p.waitForTimeout(500);
  await p.click('text=2 · Program');
  await p.screenshot({ path: './program.png' });
  await b.close();
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
