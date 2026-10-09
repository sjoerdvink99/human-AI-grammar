// End-to-end walkthrough of every process (P1–P10) through the browser UI, using the real model.
// Requires Playwright (not a dependency of the app):  PLAYWRIGHT=/path/to/node_modules/playwright/index.mjs
//   node scripts/walkthrough.mjs [url] [screenshot-dir]
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const URL = process.argv[2] || 'http://localhost:3000/';
const OUT = process.argv[3] || '.';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('dialog', (d) => d.accept());
const idle = async (t = 900000) => page.waitForFunction(() => !document.querySelector('.spinner'), null, { timeout: t });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const errors = async () => page.$eval('#view', (v) => v.querySelector('.error')?.textContent || '').catch(() => '');
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });

await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.fill('#log-line', 'A lighthouse keeper discovers that the ships she guides home every night have been empty for years.');
await page.click('.set-card:has-text("Mystery")');
log('P1 start');
await page.click('#run-pipeline');
await page.waitForTimeout(1500);
await idle();
log('P1 progress', (await page.$$eval('#progress li', (l) => l.map((x) => `${x.className}:${x.textContent}`))).join(' | '));
log('errors:', await errors());
await shot('p1-script');

// P2
await page.click('#tabs button:has-text("Title")');
log('title', await page.textContent('.title-display'));
await page.click('button:has-text("Suggest alternative titles")');
await page.waitForTimeout(500); await idle();
log('P2 candidates', await page.$$eval('.candidates button', (b) => b.map((x) => x.textContent)), await errors());
await page.click('.candidates button >> nth=1');
log('P2 new title', await page.textContent('.title-display'));
await shot('p2-title');

// P3
await page.click('#tabs button:has-text("Characters")');
const n0 = await page.locator('.grid .card input').count();
await page.click('button:has-text("Add one more character")');
await page.waitForTimeout(500); await idle();
log('P3 characters', n0, '->', await page.locator('.grid .card input').count(), await errors());
await shot('p3-characters');

// P4
await page.locator('.grid .card textarea').first().fill('Now secretly a smuggler who staged the ghost ships herself.');
await page.click('button:has-text("Regenerate plot from these characters")');
await page.waitForTimeout(500); await idle();
log('P4 scenes', await page.locator('.scene').count(), await page.inputValue('.scene textarea >> nth=0'), await errors());

// P5
await page.locator('.scene textarea').last().fill('The keeper confesses everything to the harbour master during a storm.');
const s0 = await page.locator('.scene').count();
await page.click('button:has-text("Continue plot")');
await page.waitForTimeout(500); await idle();
log('P5 scenes', s0, '->', await page.locator('.scene').count(), await errors());
await shot('p5-plot');
await page.click('button:has-text("Generate missing")');
await page.waitForTimeout(500); await idle();
log('missing buttons after fill:', await page.locator('button:has-text("Generate missing")').count(), await errors());

// P6
await page.click('#tabs button:has-text("Locations")');
// pick the first location that a current scene still uses
const nLoc = await page.locator('.split .list button').count();
for (let i = 0; i < nLoc; i++) {
  await page.click(`.split .list button >> nth=${i}`);
  if ((await page.textContent('.split .card .hint')).startsWith('Used')) break;
}
await page.fill('.split .card textarea', 'EDITED LOCATION DESCRIPTION.');
log('P6 edited location');
await shot('p6-locations');

// P7 + P8
await page.click('#tabs button:has-text("Dialogue")');
await page.click('.split .list button >> nth=0');
const before = await page.inputValue('textarea.dialogue');
await page.fill('textarea.dialogue', before + '\n\nEDITED LINE: hello.');
await page.click('button:has-text("Continue this dialogue")');
await page.waitForTimeout(500); await idle();
const after = await page.inputValue('textarea.dialogue');
log('P7/P8 dialogue length', before.length, '->', after.length, 'kept edit:', after.includes('EDITED LINE'), await errors());
await shot('p8-dialogue');

// P9 + P10
await page.click('#tabs button:has-text("Script")');
const script = await page.inputValue('textarea.script');
log('script contains edits', script.includes('EDITED LOCATION'), script.includes('EDITED LINE'));
await page.fill('.field textarea', 'A NEW LOG LINE');
log('P9 sidebar log line', await page.inputValue('#log-line'));
await page.fill('textarea.script', script + '\nTHE END');
await page.waitForTimeout(200);
log('P10 script badge', await page.textContent('.badge'));
await shot('p10-script');
await browser.close();
