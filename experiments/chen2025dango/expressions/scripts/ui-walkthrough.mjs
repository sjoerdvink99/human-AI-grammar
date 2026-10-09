// Browser walkthrough of processes 1, 2, 3(+4), 5 and 7 against a running server with the real model.
// Needs Playwright: PLAYWRIGHT_DIR=/path/with/node_modules node scripts/ui-walkthrough.mjs
import { createRequire } from 'node:module';
const require = createRequire((process.env.PLAYWRIGHT_DIR ?? process.cwd()) + '/');
const { chromium } = require('playwright');
const OUT = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on('dialog', (d) => { console.log('DIALOG', d.message()); d.accept(); });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(process.env.URL ?? 'http://localhost:5173');
await page.evaluate(() => localStorage.clear()); await page.reload();
await page.click('#load-samples');
await page.click('[data-act="demo"]');
const cell = page.locator('[data-cell="2,2"]');
await cell.click(); await page.keyboard.press('Meta+A'); await page.keyboard.type('NL');
await page.click('[data-del-row="6"]');
await page.click('[data-act="extract"]');
await page.waitForSelector('.diffs li');
console.log('diffs:', await page.locator('.diffs li').allTextContents());
await page.fill('#chat-instruction', 'Clean customers like I showed, then compute total revenue per country.');
await page.click('#send');
for (let i = 0; i < 4; i++) {
  const r = await Promise.race([
    page.waitForSelector('.q-card', { timeout: 300000 }).then(() => 'q'),
    page.waitForSelector('.explanation li', { timeout: 300000 }).then(() => 's'),
  ]);
  if (r === 's') break;
  if (i === 0) await page.screenshot({ path: OUT + '/sx-1-questions.png' });
  console.log('questions:', await page.locator('.q-text').allTextContents());
  for (const c of await page.locator('.q-card').all()) await c.locator('.opt').first().click();
  await page.click('[data-act="answer"]');
  await page.waitForSelector('.q-card', { state: 'detached' });
}
await page.waitForFunction(() => !document.querySelector('#pipeline .spinner'), null, { timeout: 300000 });
await page.screenshot({ path: OUT + '/sx-2-script.png' });
console.log('script:\n' + await page.locator('#script-body pre.code').first().innerText());
const last = page.locator('.ex-text').last();
await last.click(); await page.keyboard.press('End'); await page.keyboard.type(' Then keep only the top 3 countries.');
await page.click('[data-act="ex-apply"]');
await page.waitForSelector('#version-select', { timeout: 300000 });
await page.waitForFunction(() => !document.querySelector('#pipeline .spinner'), null, { timeout: 300000 });
console.log('script_2:\n' + await page.locator('#script-body pre.code').first().innerText());
await page.click('[data-act="run"]');
await page.waitForSelector('#provenance svg', { timeout: 300000 });
console.log('status:', await page.locator('#run-status').innerText());
const nodes = page.locator('[data-node]');
console.log('nodes:', await nodes.count());
await nodes.first().click();
console.log('selected:', await page.locator('#selected-table h3').innerText());
await page.screenshot({ path: OUT + '/sx-3-run.png', fullPage: true });
await browser.close();
