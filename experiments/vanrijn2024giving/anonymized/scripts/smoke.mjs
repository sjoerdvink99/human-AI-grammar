// UI smoke walk-through: node scripts/smoke.mjs [baseUrl] [chromiumPath]
import { chromium } from 'playwright-core';
import os from 'node:os';
import fs from 'node:fs';
const base = process.argv[2] || 'http://localhost:3002';
const exe = process.argv[3] || (() => {
  const root = os.homedir() + '/Library/Caches/ms-playwright';
  const dir = fs.readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  return `${root}/${dir}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
})();
const sonify = process.env.SONIFY === '1';
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (n) => page.screenshot({ path: `/tmp/sx-${n}.png`, fullPage: false });

await page.goto(base + '/#1');
await page.getByRole('button', { name: /Measure \d+ new/ }).click();
await page.waitForSelector('.features');
console.log('tool_1 translate: feature panels', await page.locator('.features').count());
if (sonify) {
  await page.locator('.card').first().getByRole('button', { name: 'Sonify' }).click();
  await page.waitForSelector('.candidate', { timeout: 240000 });
  await page.locator('.candidate').first().getByRole('button', { name: 'keep' }).click();
  await page.getByRole('button', { name: /Compose 1 decision/ }).click();
  await page.waitForSelector('.badge.ok');
  console.log('model translate + tool_1 modify + select + compose: ok');
}
await shot(1);
// process 2
await page.getByRole('button', { name: /Label images/ }).click();
const inputs = page.locator('.label-row .chips input');
await inputs.nth(0).fill('Sunny'); await inputs.nth(0).press('Enter');
await inputs.nth(0).fill('warm'); await inputs.nth(0).press('Enter');
await inputs.nth(1).fill('dark'); await inputs.nth(1).press('Enter');
await page.getByRole('button', { name: /Save labels and review/ }).click();
await page.waitForSelector('table.review');
await page.locator('table.review tr', { hasText: 'sunny' }).getByRole('button', { name: 'rename' }).click();
await page.locator('table.review tr', { hasText: 'sunny' }).locator('input').first().fill('bright');
await shot(2);
await page.getByRole('button', { name: /Apply review/ }).click();
await page.getByRole('button', { name: /Commit labels/ }).click();
await page.waitForSelector('text=Assign labels');
// process 4
await page.getByRole('button', { name: /Descriptors/ }).click();
for (const d of ['bright', 'warm', 'calm']) await page.locator('.col .pick button', { hasText: new RegExp('^' + d) }).first().click();
await page.getByRole('button', { name: 'Save selection' }).click();
await page.waitForSelector('.badge.ok');
await shot(4);
// process 5
await page.getByRole('button', { name: /Rate images/ }).click();
const rows = page.locator('table.rating tbody tr');
const n = await rows.count();
for (let i = 0; i < n; i++)
  for (let j = 0; j < 3; j++) await rows.nth(i).locator('.likert').nth(j).getByRole('radio').nth((i * 3 + j * 2) % 7).click();
await page.getByRole('button', { name: /Submit session/ }).click();
await page.waitForSelector('table.agg');
await shot(5);
// process 7
await page.getByRole('button', { name: /Profile$/ }).click();
await page.getByRole('button', { name: /Extract profile/ }).click();
await page.waitForSelector('.profile-row');
await shot(7);
// process 8
await page.getByRole('button', { name: /Similar items/ }).click();
await page.locator('.thumb').nth(1).click();
await page.waitForSelector('.results li');
await shot(8);
// process 9
await page.getByRole('button', { name: /Find by profile/ }).click();
await page.locator('.slider-row input[type=checkbox]').first().check();
await page.getByRole('button', { name: /Find matching items/ }).click();
await page.waitForSelector('.results li');
await shot(9);
// process 3 / 6 pages render
await page.getByRole('button', { name: /Label sounds/ }).click(); await shot(3);
await page.getByRole('button', { name: /Rate sounds/ }).click(); await shot(6);
console.log('errors:', errors.length ? errors : 'none');
await browser.close();
