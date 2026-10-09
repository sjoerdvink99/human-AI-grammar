// End-to-end walkthrough of all nine processes against a running server (npm start).
// Usage: npx tsx scripts/e2e.ts [http://localhost:3001]
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:3001';
const LONG = 400_000;
const shot = (name: string) => page.screenshot({ path: `/tmp/e2e-${name}.png`, fullPage: true });
const idle = () => page.waitForSelector('header .spinner', { state: 'detached', timeout: LONG });
const log = (s: string) => console.log(`✓ ${s}`);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();

// Process 2 (on load)
await page.waitForSelector('.category .chip');
log(`process 2: ${await page.locator('.category .chip').count()} modifier chips (r11)`);

// Process 1
await page.fill('textarea >> nth=0', 'a cat reading a book by the window on a rainy day');
await page.click('text=Refine prompt & generate');
await page.waitForSelector('header .spinner');
await idle();
const err1 = await page.locator('header .error').count();
if (err1) throw new Error(await page.locator('header .error').innerText());
await page.waitForSelector('.heat img');
log(`process 1: v1 with ${await page.locator('.heat').count()} heat-maps, ${await page.locator('.score').innerText()}`);
await shot('1');

// Process 6
await page.locator('.heat').first().click();
await page.waitForFunction(() => document.querySelector('.canvas img')?.getAttribute('src')?.startsWith('data:image/png'));
log(`process 6: overlay shown; ${await page.locator('.attention .hint').last().innerText()}`);
await shot('6');
await page.locator('.heat').first().click();

// Process 3
await page.locator('.left .chips .chip').nth(1).click();
await page.waitForSelector('.explore .match', { timeout: LONG });
const before = await page.inputValue('textarea >> nth=1');
await page.locator('.explore .match').first().click();
const after = await page.inputValue('textarea >> nth=1');
log(`process 3: prompt changed: ${before !== after}`);
await shot('3');

// Process 4
await page.click('text=Prompt database');
await page.fill('.tab-body input', 'watercolor');
await page.click('.tab-body button[type=submit]');
await page.locator('.gallery .tile').first().click();
await page.locator('.chosen .chip').last().click();
await page.click('.chosen button.primary');
log(`process 4: prompt now "${await page.inputValue('textarea >> nth=1')}"`);
await shot('4');

// Process 5
await page.click('text=Regenerate with edited prompt');
await page.waitForSelector('header .spinner');
await idle();
log(`process 5: ${await page.locator('.versions li').count()} versions`);

// Process 7
await page.click('text=Keyword weights');
await page.locator('.tab-body .chip').first().click();
await page.click('text=Generate with weights');
await page.waitForSelector('header .spinner');
await idle();
log(`process 7: ${await page.locator('.versions li').count()} versions`);

// Process 8
await page.click('text=Edit a region');
const box = (await page.locator('.canvas').boundingBox())!;
await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.05);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.95, box.y + box.height * 0.35, { steps: 5 });
await page.mouse.up();
await page.fill('.image-view input', 'add a small crescent moon');
await page.click('.image-view button.primary');
await page.waitForSelector('header .spinner');
await idle();
log(`process 8: ${await page.locator('.versions li').count()} versions, current origin ${await page.locator('.image-view h2').innerText()}`);
await shot('8');

// Process 9
const boxes = page.locator('.versions input[type=checkbox]');
for (let i = 0; i < (await boxes.count()); i++) await boxes.nth(i).check();
await page.click('text=/Compare \\d+ selected/');
await page.waitForSelector('.modal img');
log('process 9: comparison board composed');
await shot('9');

const errors = await page.locator('header .error').count();
console.log(errors ? `errors: ${await page.locator('header .error').innerText()}` : 'no errors');
await browser.close();
