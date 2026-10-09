// End-to-end walk through processes 1-6 in a real browser with the real model.
// Usage: start the server, then  PLAYWRIGHT=<path to playwright module> CHROME=<chrome binary> node scripts/e2e.cjs
const { chromium } = require(process.env.PLAYWRIGHT || 'playwright');
const OUT = process.env.SHOTS || '.';
(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
  await p.goto(process.env.URL || 'http://localhost:5173');
  await p.waitForSelector('#meta-list li');
  await p.selectOption('#table-select', 'sample:sales');
  await p.waitForTimeout(500);
  log('P1 start');
  await p.fill('#request', 'monthly units sold per category in the North region');
  await p.click('#run-btn');
  await p.waitForSelector('.chart-card svg', { timeout: 240000 });
  await p.waitForTimeout(1500);
  log('P1 charts:', await p.locator('.chart-card').count(), '| progress:', await p.textContent('#progress'));
  await p.screenshot({ path: `${OUT}/p1.png` });
  // P2
  await p.locator('.chart-card').first().click();
  await p.waitForSelector('#detail-chart svg');
  log('P2 detail open', await p.textContent('#detail-id'));
  // P3: edit the mark step; model_1 rebuilds encoding and sort
  await p.locator('.step', { hasText: 'mark' }).locator('button.ghost').click();
  await p.locator('.editor .seg button', { hasText: 'area' }).click();
  await p.locator('.editor button.primary').click();
  await p.waitForSelector('#versions button:nth-child(2)', { timeout: 120000 });
  await p.waitForTimeout(1000);
  log('P3 versions', await p.locator('#versions button').count(), '| error:', await p.textContent('#error'));
  await p.screenshot({ path: `${OUT}/p3.png` });
  // P4: property editing
  await p.click('.subtab[data-sub=props]');
  await p.waitForSelector('.props-grid');
  await p.fill('#sub-props input:not([type=number])', 'Units by month');
  await p.locator('#sub-props button.primary').click();
  await p.waitForSelector('#versions button:nth-child(3)');
  await p.waitForTimeout(800);
  log('P4 versions', await p.locator('#versions button').count(), '| title rendered:', (await p.textContent('#detail-chart')).includes('Units by month'));
  await p.click('.subtab[data-sub=spec]');
  await p.screenshot({ path: `${OUT}/p4.png` });
  // P1 loop: rewrite the request and run again
  await p.fill('#request', 'average revenue by product');
  await p.click('#run-btn');
  await p.waitForFunction(() => document.querySelector('#history').options.length > 2, null, { timeout: 240000 });
  log('round 2 done; history entries', (await p.locator('#history option').count()) - 1);
  // P5
  await p.click('.tab[data-tab=training]');
  await p.waitForSelector('.seed svg');
  await p.locator('.seed').nth(0).click();
  await p.locator('.seed').nth(9).click();
  await p.click('#gen-1');
  await p.waitForSelector('#gen-1-out .gen', { timeout: 180000 });
  log('P5 round 1 items', await p.locator('#gen-1-out .gen').count());
  await p.fill('#gen-feedback', 'Use more informal language and abbreviations.');
  await p.click('#fold-feedback');
  await p.click('#gen-2');
  await p.waitForSelector('#review-list .gen', { timeout: 180000 });
  log('P5 merged items', await p.locator('#review-list .gen').count());
  await p.locator('#review-list .rej').first().click();
  await p.click('#keep-accepted');
  await p.waitForTimeout(800);
  log('P5', await p.textContent('#review-count'), '| set:', await p.textContent('#trainset-info'));
  // P6
  await p.click('#train-btn');
  await p.waitForSelector('#train-out .bars');
  log('P6', await p.textContent('#train-out .note'), '| badge:', await p.textContent('#model-badge'));
  await p.screenshot({ path: `${OUT}/p5.png`, fullPage: true });
  log('browser errors:', errors);
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
