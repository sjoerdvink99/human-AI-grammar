// Browser walkthrough of processes 2–4 (needs `npm run dev` running and a trained embedding).
// Usage: node tests/e2e/walkthrough.mjs [url]
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5173';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('pageerror', (e) => console.error('pageerror', e.message));
await page.goto(url);
await page.waitForSelector('#emb-map', { timeout: 15000 });

// [human modify] colour a few regions with the fill tool
const paper = page.locator('.paper');
const box = await paper.boundingBox();
const at = async (fx, fy, color) => {
  await page.click(`.pencil[data-c="${color}"]`);
  await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
};
await at(0.5, 0.5, '#d62828');
await at(0.5, 0.4, '#2a9d8f');
await at(0.5, 0.6, '#2a9d8f');
await at(0.5, 0.3, '#fcbf49');
await page.screenshot({ path: 'tests/e2e/1-sketch.png' });

// [human specify] request -> full pipeline
await page.keyboard.press('s');
await page.waitForSelector('.steps li:nth-child(9).done, .steps li.error', { timeout: 300000 });
console.log('steps:', await page.locator('.steps li').allInnerTexts());
console.log('inspector:', await page.locator('.inspector figcaption').allInnerTexts());
await page.screenshot({ path: 'tests/e2e/2-projected.png' });

// process 3: browse completed versions
await page.keyboard.press('ArrowRight');
console.log('after next:', await page.locator('#view-status').innerText());
await page.screenshot({ path: 'tests/e2e/3-version2.png' });

// process 4: layer view
await page.keyboard.press('l');
await page.keyboard.press('ArrowUp');
await page.keyboard.press('ArrowUp');
console.log('layer view:', await page.locator('#view-status').innerText());
await page.screenshot({ path: 'tests/e2e/4-layer.png' });

// loop: keep colouring, suggest again
await page.keyboard.press('f');
await at(0.5, 0.15, '#3a86ff');
await page.keyboard.press('s');
await page.waitForFunction(() => document.querySelector('#round')?.textContent === 'round 2', null, { timeout: 300000 }).catch(() => {});
console.log('round:', await page.locator('#round').innerText(), await page.locator('.steps li').allInnerTexts());
await page.screenshot({ path: 'tests/e2e/5-round2.png' });
await browser.close();
