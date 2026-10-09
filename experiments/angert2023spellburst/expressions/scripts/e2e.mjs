// End-to-end walkthrough of every process with real model calls.
// Usage: npm run build && PORT=3011 npm start, then: node scripts/e2e.mjs [url] [screenshot-dir]
import { chromium } from 'playwright';

const URL = process.argv[2] || 'http://localhost:3011/';
const OUT = process.argv[3] || '.';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('dialog', (d) => d.accept());
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const nodes = () => page.locator('.react-flow__node-sketch');
const waitNodes = (n) =>
  page.waitForFunction(
    (n) => document.querySelectorAll('.react-flow__node-sketch').length >= n && !document.querySelector('.react-flow__node-pending'),
    n,
    { timeout: 180000 },
  );

await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();

// P1
await page.getByText('Run & add to history').click();
await waitNodes(1);
log('P1 nodes', await nodes().count(), 'img:', await nodes().first().locator('img').count());

// P2 + P3
await nodes().first().click();
const modifyBox = page.locator('.section.action').first().locator('textarea');
await modifyBox.fill('make the circles');
await page.waitForSelector('.suggestions button', { timeout: 60000 });
log('P3 suggestions', await page.locator('.suggestions button').count());
await page.locator('.suggestions button').first().click();
log('P3 composed prompt:', await modifyBox.inputValue());
await page.getByRole('button', { name: 'Modify', exact: true }).click();
await waitNodes(2);
log('P2 nodes', await nodes().count());

// P4 from root
await nodes().first().click();
await page.locator('.section.action').first().locator('textarea').fill('turn it into a sunset over the sea');
await page.getByRole('button', { name: /Modify with sliders/ }).click();
await waitNodes(3);
log('P4 nodes', await nodes().count(), 'semantic sliders', await page.locator('.slider-row input[type=range]').count());

// P5: move first semantic slider
const slider = page.locator('.slider-row input[type=range]').first();
await slider.evaluate((el) => {
  const s = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  s.call(el, el.max);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForTimeout(3000);
await page.locator('details.section summary', { hasText: 'Code' }).click();
const after = await page.locator('.code-readonly').textContent();
log('P5 SEMANTIC line:', after.split('\n').find((l) => l.includes('const SEMANTIC')));
log('P6 global sliders:', await page.locator('.control code').allTextContents());

// P8 duplicate + P9 edit
await page.getByRole('button', { name: 'Duplicate', exact: true }).click();
await waitNodes(4);
const ta = page.locator('.code-editor textarea');
const code = await ta.inputValue();
await ta.fill(code.replace('createCanvas(', '/* edited */ createCanvas('));
await page.getByRole('button', { name: '▶ Run' }).click();
await page.waitForTimeout(2500);
log('P9 edited code persisted:', (await ta.inputValue()).includes('/* edited */'));

// P10 merge
await nodes().nth(1).click();
await nodes().nth(2).click({ modifiers: ['Shift'] });
log('multi selected heading:', await page.locator('.inspector h2').textContent());
await page.getByRole('button', { name: 'Merge into a new sketch' }).click();
await waitNodes(5);
log('P10 merge node prompt:', (await page.locator('.node-prompt').textContent()).slice(0, 120));

// P12 + P13
await nodes().nth(0).click();
await nodes().nth(1).click({ modifiers: ['Shift'] });
await page.getByRole('button', { name: 'Compare' }).click();
await page.waitForSelector('.summary-text', { timeout: 120000 });
log('P12 summary:', (await page.locator('.summary-text').textContent()).slice(0, 120));
await page.locator('.compare-item').first().click();
await page.locator('.compare-modify textarea').fill('use a dark night background');
await page.locator('.compare-modify button.primary').click();
await waitNodes(6);
log('P13 nodes', await nodes().count());
await page.locator('.comparison-panel button.link').click();

// P11 extract
await nodes().nth(1).click();
await page.locator('.section.action').nth(1).locator('textarea').fill('only one circle');
await page.getByRole('button', { name: 'Extract', exact: true }).click();
await waitNodes(7);
log('P11 nodes', await nodes().count());

// P14 regenerate via the first modify edge
await page.locator('.react-flow__edge.op-modify').first().locator('path').last().dispatchEvent('click');
await page.getByRole('button', { name: /Regenerate output/ }).click();
await page.waitForFunction(() => [...document.querySelectorAll('.versions')].some((e) => e.textContent.includes('/2')), null, { timeout: 180000 });
log('P14 versions badge:', await page.locator('.versions').allTextContents());

// P15 delete the last node
const before15 = await nodes().count();
await nodes().last().click();
await page.getByRole('button', { name: 'Delete' }).click();
await page.waitForTimeout(500);
log('P15 nodes', before15, '->', await nodes().count());

log('nodes with execution errors:', await page.locator('.thumb-error').count(), 'toasts:', await page.locator('.toast').allTextContents());
await page.locator('.react-flow__controls-fitview').click().catch(() => {});
await page.screenshot({ path: `${OUT}/final.png` });
await nodes().nth(2).click();
await page.screenshot({ path: `${OUT}/semantic.png` });
await browser.close();
