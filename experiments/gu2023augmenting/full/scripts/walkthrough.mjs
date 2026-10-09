// Drives each process once in the running app and saves screenshots to data/shots.
import { chromium } from 'playwright';
import fs from 'node:fs';
const base = process.env.URL ?? 'http://localhost:5173';
const scanId = process.argv[2];
fs.mkdirSync('data/shots', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto(base);
await page.selectOption('header select', scanId);
await page.waitForSelector('.rec.local');
await page.waitForTimeout(800);
await page.screenshot({ path: 'data/shots/1-overview.png' });
// P2: select local
await page.locator('.rec.local rect').first().click({ force: true });
await page.waitForTimeout(900);
await page.screenshot({ path: 'data/shots/2-local.png' });
// P2: select HPF
await page.locator('.rec.hpf:not(.faint) rect').first().click({ force: true });
await page.waitForTimeout(900);
await page.screenshot({ path: 'data/shots/3-hpf.png' });
// P3: select cell
const box = await page.locator('.viewer').boundingBox(); const circles = page.locator('.cell circle'); const n = await circles.count(); for (let i = 0; i < n; i++) { const b = await circles.nth(i).boundingBox(); if (b && b.x > box.x + 40 && b.y > box.y + 40 && b.x + b.width < box.x + box.width - 40 && b.y + b.height < box.y + box.height - 60) { await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); break; } }
await page.waitForTimeout(900);
// P3 evaluate
await page.getByRole('button', { name: 'Mitotic', exact: true }).click();
// P4 evidence
await page.getByRole('button', { name: 'Explain AI finding' }).click();
await page.waitForSelector('.evidence img');
await page.waitForTimeout(600);
await page.screenshot({ path: 'data/shots/4-cell-evidence.png' });
// P6: back to field, edge + numbered cue
await page.getByRole('button', { name: '← back to field' }).click();
await page.waitForTimeout(800);
const edges = await page.locator('.edge').count();
await page.locator('.edge').first().click();
await page.waitForTimeout(800);
await page.locator('.cues button').nth(2).click();
await page.waitForTimeout(900);
await page.screenshot({ path: 'data/shots/5-hpf-nav.png' });
// P5: change settings
const before = await page.locator('.cell').count();
await page.locator('.slider input').nth(3).fill('1');
await page.waitForTimeout(300);
const after = await page.locator('.cell').count();
await page.screenshot({ path: 'data/shots/6-settings.png' });
console.log(JSON.stringify({ edges, cellsBefore: before, cellsAfterSensitivity1: after }));
await browser.close();
