// UI walkthrough of all five processes against a running server (npm start). Usage: node scripts/walkthrough.mjs [url]
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://localhost:3001';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const log = (...a) => console.log('✓', ...a);
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.ov-row');
log('P1 overview rendered with', await page.locator('.ov-row').count(), 'cells and', await page.locator('.overview path').count(), 'arcs');

// P1 [human select] on the overview
const rows = page.locator('.ov-row');
for (const i of [11, 12, 13]) await rows.nth(i).click();
log('P1 selected', await page.locator('.cell.selected').count(), 'cells');

// P2 [human specify] + generation
await page.fill('.settings input[placeholder]', 'house price model');
await page.click('.segmented button:has-text("Brief")');
await page.click('button:has-text("Generate slide")');
await page.waitForSelector('.steps li', { timeout: 10000 });
await page.waitForSelector('.banner.draft', { timeout: 180000 });
log('P2 steps:', (await page.locator('.steps li.done').allInnerTexts()).length, 'done');
await page.screenshot({ path: 'docs/screenshot-generated.png' });

// P3 [human select] title, [human modify] drag
const chips = page.locator('.chip');
log('P3 title candidates:', await chips.count());
await chips.nth(1).click();
const title = await page.locator('.slide-editor .el-title h1').innerText();
log('P3 chosen title:', title);
const el = page.locator('.slide-editor .slide-el.el-bullets').first();
const box = await el.boundingBox();
await page.mouse.move(box.x + 20, box.y + 20);
await page.mouse.down();
await page.mouse.move(box.x + 60, box.y + 40, { steps: 5 });
await page.mouse.up();
const box2 = await el.boundingBox();
log('P3 dragged bullets by', Math.round(box2.x - box.x), 'px; meta:', await page.locator('.toolbar .meta').innerText());
await el.dblclick();
await page.locator('.el-editor').fill('Edited first bullet\nRandom forest MAE 21.4');
await page.locator('.toolbar .meta').click();
log('P3 bullets now:', await el.innerText());

// P5 [human modify] notebook, [tool modify] slide
const cell = page.locator('.cell').nth(13);
await cell.locator('.edit-btn').click();
const ta = cell.locator('textarea');
await ta.fill((await ta.inputValue()).replace(/predictions/g, 'preds'));
await cell.locator('button:has-text("Save")').click();
await page.waitForSelector('.banner.stale');
log('P5 stale banner:', await page.locator('.banner.stale span').innerText());
await page.click('button:has-text("Update slide from notebook")');
await page.waitForSelector('.banner.info');
log('P5 update log:', await page.locator('.banner.info span').innerText(), '|', await page.locator('.toolbar .meta').innerText());
await page.screenshot({ path: 'docs/screenshot-updated.png' });

// P4 manual slide
await page.click('button:has-text("+ Manual slide")');
await page.click('.template:has-text("Bullets + visual")');
log('P4 manual slide elements:', await page.locator('.slide-editor .slide-el').count(), '|', await page.locator('.toolbar .meta').innerText());
const tEl = page.locator('.slide-editor .el-title');
await tEl.dblclick();
await page.locator('.el-editor').fill('My manual slide');
await page.locator('.toolbar .meta').click();
log('P4 edited title:', await tEl.innerText(), '|', await page.locator('.toolbar .meta').innerText());
await page.screenshot({ path: 'docs/screenshot-manual.png' });
await browser.close();
