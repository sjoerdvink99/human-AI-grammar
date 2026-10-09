// Browser walkthrough of processes 2-4 (and the Model tab). Needs `npm run dev` running.
import { chromium } from 'playwright';
const out = process.argv[2] ?? '/tmp/shots';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173');
await page.waitForSelector('text=Model ✓');
// [human modify] r3: draw an extra button on the drawing layer
const c = page.locator('.layers canvas').nth(1);
const b = await c.boundingBox();
const sx = b.width / 640, sy = b.height / 440;
const pt = (x, y) => [b.x + x * sx, b.y + y * sy];
const stroke = async (pts) => { await page.mouse.move(...pt(...pts[0])); await page.mouse.down(); for (const p of pts.slice(1)) await page.mouse.move(...pt(...p), { steps: 12 }); await page.mouse.up(); };
await stroke([[400, 350], [560, 350], [560, 392], [400, 392], [400, 349]]);
await stroke([[420, 371], [440, 365], [460, 377], [480, 365], [500, 377], [520, 365], [540, 371]]);
await page.screenshot({ path: `${out}/1-sketch.png` });
// [human specify] r5 + Recognize
await page.click('text=Both layers');
await page.click('text=Recognize ▶');
await page.waitForSelector('.tile', { timeout: 180000 });
console.log('tiles', await page.locator('.tile').count(), 'history', await page.locator('.proto-bar').innerText());
await page.screenshot({ path: `${out}/2-recognized.png`, fullPage: true });
// process 3: retype tile 0 to button
await page.locator('.tile select').first().selectOption('button');
console.log('after retype:', await page.locator('.proto-bar').innerText());
// process 4: split the first text tile (whole element)
const textTile = page.locator('.tile', { has: page.locator('select', { hasText: 'text' }) }).filter({ has: page.locator('option:checked', { hasText: /^text$/ }) }).first();
await textTile.locator('text=Split element').click();
console.log('after split:', await page.locator('.proto-bar').innerText(), await textTile.locator('.tile-actions').innerText());
await page.screenshot({ path: `${out}/3-edited.png`, fullPage: true });
const frame = page.frameLocator('iframe');
console.log('prototype buttons', await frame.locator('button').count(), 'inputs', await frame.locator('input').count(), 'text', await frame.locator('p').count());
// loop: Edit sketch again
await page.click('text=Edit sketch again');
console.log('recognize visible again:', await page.locator('text=Recognize ▶').isVisible());
await page.click('text=Model ✓');
await page.waitForSelector('.params');
await page.screenshot({ path: `${out}/4-model.png`, fullPage: true });
await browser.close();
