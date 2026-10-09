// Browser walk-through of all six processes (needs `playwright` installed and the server on :3123).
// Usage: node scripts/ui-smoke.mjs <reference-image>
import { chromium } from 'playwright';
const img = process.argv[2];
const base = process.env.BASE_URL || 'http://localhost:3123/';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1500, height: 1100 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
await p.goto(base);
// P1
await p.setInputFiles('#file', img);
await p.waitForFunction(() => /analysed|rror/.test(document.querySelector('#status').textContent), null, { timeout: 200000 });
console.log('status:', await p.textContent('#status'));
for (let i = 0; i < 3; i++) await p.locator('#keywords .chip').nth(i).click();
console.log('boxes:', await p.$$eval('#canvas .box', (x) => x.length));
const bb = await (await p.$('#canvas .box')).boundingBox();
await p.mouse.move(bb.x + 10, bb.y + 20); await p.mouse.down(); await p.mouse.move(bb.x + 60, bb.y + 60, { steps: 5 }); await p.mouse.up();
console.log('after drag:', await p.textContent('#layout-version'));
// P3
await p.fill('#custom-keyword', 'paper lantern'); await p.click('#form-custom button');
// P2
await p.click('#btn-expand'); await p.waitForSelector('#suggestions .chip', { timeout: 120000 });
await p.locator('#suggestions .chip').first().click();
console.log('boxes after add + expand:', await p.$$eval('#canvas .box', (x) => x.length));
// P4 region
await p.click('#btn-region');
const cb = await (await p.$('#canvas')).boundingBox();
await p.mouse.move(cb.x + cb.width * 0.1, cb.y + cb.height * 0.1); await p.mouse.down();
await p.mouse.move(cb.x + cb.width * 0.9, cb.y + cb.height * 0.8, { steps: 5 }); await p.mouse.up();
console.log(await p.textContent('#region-info'));
await p.screenshot({ path: 'ui-1.png' });
await p.click('#btn-gen-region');
await p.waitForSelector('.idea .actions button', { timeout: 300000 });
// P6
await p.locator('.idea .actions button').first().click();
// P5
await p.click('#btn-gen-free');
await p.waitForFunction(() => document.querySelectorAll('.round').length === 2
  && ![...document.querySelectorAll('.round h4 small')].some((h) => h.textContent.startsWith(' —'))
  && document.querySelectorAll('.variations img').length >= 1
  && ![...document.querySelectorAll('.idea p.muted')].length, null, { timeout: 450000 }).catch((e) => console.log('wait:', e.message));
console.log('rounds:', await p.$$eval('.round h4', (x) => x.map((h) => h.textContent)));
console.log('variation imgs:', await p.$$eval('.variations img', (x) => x.length), 'idea imgs:', await p.$$eval('.idea > .img img', (x) => x.length),
  'errors:', await p.$$eval('.err', (x) => x.map((e) => e.textContent)));
await p.screenshot({ path: 'ui-2.png', fullPage: true });
await b.close();
