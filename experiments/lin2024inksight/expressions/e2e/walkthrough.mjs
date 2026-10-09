// End-to-end walkthrough of all six processes against a running app (npm run build && npm start).
// Usage: node e2e/walkthrough.mjs [url]   — uses the real model via the backend.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const URL = process.argv[2] ?? 'http://localhost:8787';
const OUT = new globalThis.URL('./screenshots/', import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on('console', (m) => m.type() === 'error' && console.log('console error:', m.text()));
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();

const bars = 'svg.chart rect[fill]:not([fill="transparent"])';
async function drawCircleAround(idxs, pad = 10) {
  const boxes = [];
  for (const i of idxs) boxes.push(await page.locator(bars).nth(i).boundingBox());
  const x0 = Math.min(...boxes.map((b) => b.x)) - pad, x1 = Math.max(...boxes.map((b) => b.x + b.width)) + pad;
  const y0 = Math.min(...boxes.map((b) => b.y)) - pad, y1 = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
  await page.mouse.move(cx + rx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) await page.mouse.move(cx + rx * Math.cos((i / 40) * 2 * Math.PI), cy + ry * Math.sin((i / 40) * 2 * Math.PI));
  await page.mouse.up();
}

// Process 1: region sketch around Jul & Aug bars
await drawCircleAround([6, 7]);
await page.waitForSelector('.doc-editor textarea', { timeout: 120000 });
console.log('P1 doc:', await page.locator('.doc-editor textarea').inputValue());
console.log('P1 trace:', await page.locator('.trace summary').innerText());
console.log('P1 cards:', await page.locator('.cards .card').count());

// Process 3: edit documentation
const ta = page.locator('.doc-editor textarea');
await ta.fill('Summer peak: ' + (await ta.inputValue()));
console.log('P3 edited badge:', await page.locator('.badge.edited').count(), '| card text:', (await page.locator('.card-text').first().innerText()).slice(0, 40));

// Process 2: comparisons
await page.getByRole('button', { name: /Suggest comparisons/ }).click();
await page.waitForSelector('.cmp-cards li', { timeout: 120000 });
console.log('P2 comparison cards:', await page.locator('.cmp-cards li textarea').evaluateAll((els) => els.map((e) => e.value)));
await page.locator('.cmp-cards li').first().getByRole('checkbox').check();
await page.locator('.cmp-cards li').nth(1).locator('textarea').fill('Edited comparison.');
await page.getByRole('button', { name: /Add \d+ to card/ }).click();
console.log('P2 kept:', await page.locator('.comparisons .kept li').allInnerTexts());

// Process 1 again: tap on the Jan bar
const jan = await page.locator(bars).nth(0).boundingBox();
await page.mouse.click(jan.x + jan.width / 2, jan.y + jan.height / 2);
await page.waitForFunction(() => document.querySelectorAll('.cards .card').length === 2, null, { timeout: 120000 });
await page.waitForSelector('.doc-editor textarea', { timeout: 120000 });
console.log('P1 tap doc:', await page.locator('.doc-editor textarea').inputValue());

// Process 4: select both cards and group
for (const cb of await page.locator('.cards .card input[type=checkbox]').all()) await cb.check();
await page.getByPlaceholder(/Group title/).fill('Revenue highlights');
await page.getByRole('button', { name: /Group 2 cards/ }).click();
console.log('P4 hierarchy leaves:', await page.locator('.h-leaf').count(), '| group:', await page.locator('.h-title').inputValue());

// Process 5: rename group, drag a leaf to reorder
await page.locator('.h-title').fill('Seasonality');
const before = await page.locator('.h-leaf .link').allInnerTexts();
await page.locator('.h-leaf').nth(1).dragTo(page.locator('.h-leaf').nth(0));
console.log('P5:', await page.locator('.h-title').inputValue(), before, '→', await page.locator('.h-leaf .link').allInnerTexts());

// Process 6: select card, edit, recolour
await page.locator('.cards .card .title').first().click();
await page.locator('.card-edit input').first().fill('Summer peak');
await page.locator('.card-edit .swatch-btn').nth(4).click();
console.log('P6 leaves:', await page.locator('.h-leaf .link').allInnerTexts());
await page.screenshot({ path: `${OUT}/bar-chart.png` });

// line sketch on the line chart
await page.selectOption('#chart', 'visitors');
const svg = await page.locator('svg.chart').boundingBox();
await page.mouse.move(svg.x + svg.width * 0.15, svg.y + svg.height * 0.6);
await page.mouse.down();
for (let i = 0; i <= 20; i++) await page.mouse.move(svg.x + svg.width * (0.15 + i * 0.015), svg.y + svg.height * (0.6 - i * 0.01));
await page.mouse.up();
await page.waitForSelector('.doc-editor textarea', { timeout: 120000 });
console.log('line trace:', await page.locator('.trace summary').innerText());
console.log('line doc:', await page.locator('.doc-editor textarea').inputValue());
await page.screenshot({ path: `${OUT}/line-chart.png` });
await browser.close();
