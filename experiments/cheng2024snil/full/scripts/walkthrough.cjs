const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.HOME + '/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing' });
  const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
  p.on('console', m => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await p.goto('http://localhost:3017/');
  await p.waitForSelector('.game-btn');
  await p.click('.game-btn >> nth=1');
  await p.waitForSelector('.scoreline');
  await p.screenshot({ path: 'walkthrough-1-game.png' });
  await p.fill('textarea', process.argv[2] || 'The Foundry survived a late Lumberjacks push, with Victor Amadi outscoring Caleb Whitmore.');
  await p.click('button.primary');
  await p.waitForSelector('.news', { timeout: 300000 });
  await p.screenshot({ path: 'walkthrough-2-news.png', fullPage: true });
  // P3 hover
  const box = await p.locator('.gameflow svg').boundingBox();
  await p.mouse.move(box.x + box.width * 0.55, box.y + box.height / 2);
  await p.waitForSelector('.gf-tip');
  console.log('TIP', await p.textContent('.gf-tip'));
  await p.screenshot({ path: 'walkthrough-3-hover.png' });
  // P4 remove then add back, drag
  const before = await p.$$eval('.thumb-title', els => els.map(e => e.textContent));
  await p.click('.thumb >> nth=1 >> .x');
  await p.waitForSelector('.shelf-item');
  await p.click('.shelf-item button');
  await p.waitForFunction(() => !document.querySelector('.shelf-item'));
  await p.dragAndDrop('.thumb >> nth=0', '.dropzone.end');
  await p.waitForTimeout(800);
  const after = await p.$$eval('.thumb-title', els => els.map(e => e.textContent));
  console.log('ORDER', before, '->', after);
  const h2 = await p.$$eval('.episode h2', els => els.map(e => e.textContent));
  console.log('STORY ORDER', h2);
  // P6 chart
  await p.click('.thumb >> nth=0');
  await p.click('.seg button:has-text("Stacked")');
  await p.waitForTimeout(800);
  console.log('P6 fact', await p.textContent('.editor .fact'));
  // P5 description
  const ta = p.locator('.editor textarea');
  await ta.fill('Victor Amadi grabbed the most rebounds of anyone in this stretch.');
  await p.click('.editor button.primary');
  await p.waitForFunction(() => !document.querySelector('.editor textarea')?.disabled && document.querySelector('.editor button.primary')?.disabled, null, { timeout: 200000 });
  await p.waitForTimeout(500);
  console.log('P5 fact', await p.textContent('.editor .fact'));
  console.log('P5 text', (await p.textContent('.episode.selected .ep-text p')).slice(0, 300));
  await p.screenshot({ path: 'walkthrough-4-edited.png', fullPage: true });
  console.log('version', await p.textContent('.version'));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
