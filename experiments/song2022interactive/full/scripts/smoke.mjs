// UI walkthrough of all processes: node scripts/smoke.mjs
// (server must run with NODE_ENV=production on :3001 after `npm run build`)
import puppeteer from 'puppeteer-core';
import os from 'node:os';
import fs from 'node:fs';

const CHROME =
  process.env.CHROME_PATH ??
  `${os.homedir()}/.cache/puppeteer/chrome-headless-shell/mac_arm-148.0.7778.97/chrome-headless-shell-mac-arm64/chrome-headless-shell`;
const URL = process.env.APP_URL ?? 'http://localhost:3001';
const log = (...a) => console.log('[smoke]', ...a);
fs.mkdirSync('docs', { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, defaultViewport: { width: 1500, height: 1000 } });
const page = await browser.newPage();
page.on('pageerror', (e) => log('PAGE ERROR', e.message));
const waitText = (t, timeout = 300000) => page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, t);
const tabs = () => page.$eval('.tabs', (e) => e.innerText.replace(/\n/g, ' '));

await page.goto(URL);
await waitText('Database ready');
log('process 1: database prepared, overview shown');
await page.screenshot({ path: 'docs/1-overview.png' });

const thumbs = await page.$$('.thumb');
await thumbs[Number(process.env.SOURCE_INDEX ?? 2)].click();
log('process 2: selected source graph');
const svg = await page.$('svg.brushable');
const b = await svg.boundingBox();
const brush = async (fx0, fy0, fx1, fy1) => {
  await page.mouse.move(b.x + b.width * fx0, b.y + b.height * fy0);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * fx1, b.y + b.height * fy1, { steps: 8 });
  await page.mouse.up();
};
await brush(0.01, 0.01, 0.7, 0.99);
let qtext = await page.$eval('.query-box', (e) => e.innerText);
if (qtext.includes('Select at least') || qtext.includes('no nodes')) {
  await brush(0.005, 0.005, 0.995, 0.995);
  qtext = await page.$eval('.query-box', (e) => e.innerText);
}
log('process 2: brushed region ->', qtext.split('\n').slice(0, 2).join(' '));
await page.screenshot({ path: 'docs/2-query.png' });

await page.click('.query-box button.primary');
await waitText('Matches (');
log('process 3: results ->', await tabs());
await page.screenshot({ path: 'docs/3-results.png', fullPage: true });

const cards = await page.$$('.result-card');
if (cards.length) {
  await cards[0].click();
  await page.waitForSelector('.comparison');
  log('process 4: comparison ->', await page.$eval('.comparison h3', (e) => e.innerText));
  await page.screenshot({ path: 'docs/4-comparison.png', fullPage: true });
}

const chips = await page.$$('.chip');
await chips[0].click();
await page.click('.constraints button.primary');
await waitText('Filtered (');
log('process 5: ->', await tabs());

await page.click('.approximate input[type=checkbox]');
log('process 6: approximate search enabled');
await page.waitForFunction(() => document.querySelector('.approximate .steps') && !document.querySelector('.approximate .stage'), {
  timeout: 600000,
});
log('process 6: steps ->', await page.$eval('.approximate .steps', (e) => e.innerText.replace(/\n/g, ' | ')));
log('process 7: ->', await tabs());
const approxCards = await page.$$('.result-card');
if (approxCards.length) {
  await approxCards[0].click();
  await page.waitForSelector('.comparison');
  log('process 7 comparison ->', await page.$eval('.comparison', (e) => e.innerText.split('\n').slice(0, 4).join(' ')));
}
await page.screenshot({ path: 'docs/5-approximate.png', fullPage: true });
const err = await page.$('.error');
if (err) log('ERROR BANNER:', await err.evaluate((e) => e.innerText));
await browser.close();
