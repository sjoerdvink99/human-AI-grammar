// Walks through every process of design.json in the running app (npm run dev) with a headless browser.
// Usage: NODE_PATH=<dir with playwright installed> CHROME=<chromium path> node scripts/e2e-walkthrough.cjs
const { chromium } = require('playwright');
const URL = process.env.APP_URL || 'http://localhost:5173/';
const SHOTS = process.env.SHOTS || '.tmp';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function waitJobs(page, timeout = 240000) {
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('.job:not(.failed)'), null, { timeout });
  const failed = await page.$$eval('.job.failed', (els) => els.map((e) => e.textContent));
  if (failed.length) throw new Error('Job failed: ' + failed.join(' | '));
}
const count = (page) => page.$$eval('.gnode', (e) => e.length);
const clickNode = (page, id, multi) =>
  page.locator('.gnode', { has: page.locator('.gnode-id', { hasText: new RegExp(`^${id}$`) }) }).click({ modifiers: multi ? ['Shift'] : [] });
const chartSrc = (page) => page.$eval('.chart-large img', (i) => i.src);

(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  page.on('pageerror', (e) => log('PAGE ERROR', e.message));
  await page.goto(URL);
  await page.evaluate(() => localStorage.clear());
  await page.reload();

  // P1 execute + compose root
  await page.click('text=Run & add to graph');
  await page.waitForSelector('.gnode img');
  log('P1 nodes', await count(page));

  // P3 suggest → select → instruction
  await clickNode(page, 'n1');
  await page.fill('.instruction-box textarea', 'make it look better');
  await page.click('text=Suggest instructions');
  await page.waitForSelector('.suggestion', { timeout: 120000 });
  const sug = await page.locator('.suggestion').first().textContent();
  await page.locator('.suggestion').first().click();
  log('P3 suggestion became instruction:', (await page.inputValue('.instruction-box textarea')) === sug);

  // P2 edit with AI
  await page.click('text=Edit with AI');
  await waitJobs(page);
  log('P2 nodes', await count(page));

  // P4 widgets
  await clickNode(page, 'n1');
  await page.fill('.instruction-box textarea', 'let me pick the x field and the point size');
  await page.click('text=Make widgets');
  await waitJobs(page);
  log('P4 nodes', await count(page), 'widgets', await page.$$eval('.widget', (e) => e.length));
  await page.screenshot({ path: `${SHOTS}/p4.png` });

  // P5 change a widget
  const b1 = await chartSrc(page);
  const sel = page.locator('.widget select').first();
  if (await sel.count()) {
    const opts = await sel.locator('option').allTextContents();
    await sel.selectOption(opts[opts.length - 1]);
  } else {
    await page.locator('.widget input').first().fill('150');
  }
  await page.waitForTimeout(1500);
  log('P5 chart changed', b1 !== (await chartSrc(page)));

  // P6 extract literals / P7 tweak one
  await page.click('.tabs >> text=Tweak values');
  const rows = await page.$$eval('.tweak-panel tr', (e) => e.length);
  const b2 = await chartSrc(page);
  const enumSel = page.locator('.tweak-panel select').first();
  await enumSel.selectOption({ index: 1 });
  await page.waitForTimeout(1500);
  log('P6 literals', rows, '| P7 chart changed', b2 !== (await chartSrc(page)));

  // P8 combine n1 + n2
  await clickNode(page, 'n1');
  await clickNode(page, 'n2', true);
  await page.click('text=Side by side');
  await waitJobs(page);
  log('P8 nodes', await count(page), 'error nodes', await page.$$eval('.gnode.error', (e) => e.length));

  // P9 direct code edit + run on the combined node
  await page.click('.tabs >> text=Code');
  const id9 = await page.$eval('.inspector .gnode-id', (e) => e.textContent);
  await page.locator('.code-panel .cm-content').first().click();
  await page.keyboard.press('Meta+a');
  await page.keyboard.insertText(
    JSON.stringify({ $schema: 'https://vega.github.io/schema/vega-lite/v5.json', data: { url: 'data/cars.json' }, mark: 'tick', encoding: { x: { field: 'Horsepower', type: 'quantitative' } } }),
  );
  const b3 = await chartSrc(page);
  await page.click('text=▶ Run');
  await page.waitForTimeout(1500);
  log('P9', id9, 'chart changed', b3 !== (await chartSrc(page)));

  // P10 blend
  await clickNode(page, 'n1');
  await clickNode(page, 'n2', true);
  await page.click('text=Blend into a new chart');
  await waitJobs(page);
  log('P10 nodes', await count(page), '|', (await page.textContent('.provenance')).slice(0, 120));

  // P11 extract
  await clickNode(page, 'n1');
  await page.fill('.instruction-box textarea', 'only the cars from Europe');
  await page.click('text=Extract part');
  await waitJobs(page);
  log('P11 nodes', await count(page));

  // P12 compare
  await clickNode(page, 'n1');
  await clickNode(page, 'n2', true);
  await page.click('text=⚖ Compare');
  await waitJobs(page);
  log('P12 points', await page.$$eval('.compare-points li', (e) => e.length));

  // P13 follow-up from a comparison point
  await page.locator('.compare-points .point-text').first().click();
  await page.fill('.followup textarea', 'add a chart title describing what it shows');
  await page.click('.followup >> button.primary');
  await waitJobs(page);
  log('P13 nodes', await count(page));
  await page.screenshot({ path: `${SHOTS}/p13.png` });

  // P14 regenerate n2
  await clickNode(page, 'n2');
  await page.click('text=Regenerate');
  await waitJobs(page);
  log('P14 versions tab present', (await page.locator('.tabs >> text=Versions').count()) === 1);

  // P15 delete n2
  const n0 = await count(page);
  page.once('dialog', (d) => d.accept());
  await page.click('.inspector >> text=Delete');
  await page.waitForTimeout(500);
  log('P15 nodes', n0, '->', await count(page));
  await page.screenshot({ path: `${SHOTS}/final.png` });
  await browser.close();
})().catch((e) => {
  console.error('FAILED', e.message);
  process.exit(1);
});
