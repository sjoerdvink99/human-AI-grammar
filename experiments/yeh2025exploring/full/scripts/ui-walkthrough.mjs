// Walk through every process in a headless browser. Usage: node scripts/ui-walkthrough.mjs [url]
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://localhost:3001';
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
const step = (s) => console.log('·', s);

await page.goto(url);
await Promise.all([
  page.waitForResponse((r) => r.url().endsWith('/api/dataset/sample'), { timeout: 120000 }),
  page.getByRole('button', { name: 'Load sample dataset' }).first().click(),
]);
await page.waitForSelector('table tbody tr', { timeout: 120000 });
step('P1 dataset embedded + projected, table shown');
await page.waitForFunction(() => !document.body.innerText.includes('clustering & naming'), null, { timeout: 120000 });
step('P2 categories: ' + (await page.locator('.cats li .name').allInnerTexts()).join(' | '));
// P3 filter: toggle question type
await page.getByLabel(/question/).uncheck();
step('P3 filter → ' + (await page.locator('.summary').innerText()));
await page.getByLabel(/question/).check();
// P1 select via table
await page.locator('table tbody tr').nth(0).click();
step('P1 selected: ' + (await page.locator('.sent').innerText()));
await page.screenshot({ path: 'docs/screenshot-explore.png' });

// P7 LLM
await page.getByRole('button', { name: 'LLM', exact: true }).click();
await page.waitForSelector('.idea', { timeout: 120000 });
step('P7 ideas: ' + (await page.locator('.idea').count()));
await page.locator('.idea').first().click();
await page.getByRole('button', { name: 'Generate', exact: true }).click();
await page.waitForSelector('.tabs button.on:has-text("Results")', { timeout: 180000 });
await page.waitForSelector('.pane table tbody tr', { timeout: 30000 });
step('P7/P10 results rows: ' + (await page.locator('.pane table tbody tr').count()));

// P4/P5 concepts
await page.getByRole('button', { name: 'Concepts', exact: true }).click();
await page.waitForSelector('.concepts li', { timeout: 180000 });
await page.locator('.concepts li input').nth(1).check();
await page.locator('.concepts li input').nth(5).check();
await page.getByRole('button', { name: 'Generate', exact: true }).click();
await page.waitForSelector('text=Decoded from edited embedding', { timeout: 240000 });
step('P5/P8 concept results rows: ' + (await page.locator('.pane table tbody tr').count()));

// P6 interpolation: draw on plot
await page.getByRole('button', { name: 'Interpolation', exact: true }).click();
await page.getByRole('button', { name: /Draw toward/ }).click();
const box = await page.locator('.plot').boundingBox();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.25, { steps: 8 });
await page.mouse.up();
await page.waitForSelector('input[name=endpoint]', { timeout: 30000 });
step('P6 endpoint suggestions: ' + (await page.locator('input[name=endpoint]').count()));
await page.locator('.go input[type=number]').fill('3');
await page.getByRole('button', { name: 'Interpolate' }).click();
await page.waitForSelector('text=Raw decoded sentences', { timeout: 300000 });
step('P6/P9 interpolation results rows: ' + (await page.locator('.pane table tbody tr').count()));

// P8-10 curate: edit + delete in history
await page.getByRole('button', { name: /History/ }).click();
const first = page.locator('.pane table tbody tr').first();
await first.getByTitle('Edit').click();
await page.locator('input.edit').fill('Edited by the walkthrough.');
await page.locator('input.edit').press('Enter');
await page.locator('.pane table tbody tr').nth(1).getByTitle('Delete').click();
await page.waitForTimeout(1500);
step('curate: ' + (await page.locator('.bar span').last().innerText()) + '; edited tag: ' + (await page.locator('.tag', { hasText: 'edited' }).count()));
await page.screenshot({ path: 'docs/screenshot-augment.png' });
console.log('console errors:', errors.length ? errors : 'none');
await browser.close();
