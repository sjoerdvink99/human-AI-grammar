// End-to-end walkthrough of all three processes in a real browser (uses the real model).
// Usage: PLAYWRIGHT=/path/to/node_modules/playwright-core/index.mjs CHROME=/path/to/chrome OUT=/tmp/x \
//        node scripts/walkthrough.mjs [http://localhost:3000]
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright-core');
const OUT = process.env.OUT || '.';
const URL_ = process.argv[2] || 'http://localhost:3000/';
const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(URL_);

// Process 1
await page.click('#strategy button[data-value="repetition"]');
await page.fill('#data_sentence', 'Americans throw away about 60 million tons of food every year.');
await page.click('#btn_generate');
await page.waitForTimeout(1500);
await page.screenshot({ path: `${OUT}/s1.png` });
await page.waitForSelector('#ranked_list li', { timeout: 300000 });

// Process 2
const before = await page.$$eval('#ranked_list .text', (n) => n.map((x) => x.textContent));
await page.locator('.w-similarity input').fill('0');
const after = await page.$$eval('#ranked_list .text', (n) => n.map((x) => x.textContent));
console.log('P2 weights reorder list:', JSON.stringify(before) !== JSON.stringify(after));
await page.click('#ranked_list li:first-child input[type=radio]');
await page.fill('#chosen_analogy', `${await page.inputValue('#chosen_analogy')} `);
await page.screenshot({ path: `${OUT}/s2.png`, fullPage: true });

// Process 3
await page.click('#btn_design');
await page.waitForSelector('#design_box:not(.hidden)', { timeout: 300000 });
const nObj = await page.locator('.kw-objects .chip input[type=checkbox]').count();
for (let i = 2; i < nObj; i++) await page.locator('.kw-objects .chip input[type=checkbox]').nth(i).click();
await page.screenshot({ path: `${OUT}/s3.png`, fullPage: true });
await page.click('#btn_materials');
await page.waitForFunction(() => document.querySelectorAll('.material.ready, .material.failed').length === document.querySelectorAll('.material').length, null, { timeout: 600000 });
console.log('P3 materials:', await page.$$eval('.material', (n) => n.map((x) => x.className)));
for (const b of await page.$$('.material.ready button:text("Add")')) await b.click();
await page.click('[data-act="caption"]');
const box = await page.locator('.stage image').last().boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await page.mouse.down(); await page.mouse.move(box.x + 50, box.y + 20); await page.mouse.up();
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act="png"]')]);
console.log('P3 export:', dl.suggestedFilename());
await page.locator('#composer').screenshot({ path: `${OUT}/s4.png` });
console.log('page errors:', errors);
await browser.close();
