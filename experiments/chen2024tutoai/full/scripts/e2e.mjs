// End-to-end walkthrough of all four processes against a running server (default http://localhost:3101).
// Uses real model calls. Screenshots go to .tmp-e2e/.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const URL = process.env.APP_URL || 'http://localhost:3101';
await mkdir('.tmp-e2e', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('console', (m) => m.type() === 'error' && console.log('[console]', m.text()));
const shot = (n) => page.screenshot({ path: `.tmp-e2e/${n}.png`, fullPage: false });

await page.goto(URL);
await page.getByText('Load the sample video').click();
await page.getByText(/15 segments/).waitFor();
await shot('01-upload');
await page.getByText('Extract tutorial components with AI').click();
console.log('extracting…');
const review = page.getByRole('button', { name: /Review & complete tutorial/ });
await page.waitForFunction(() => {
  const b = [...document.querySelectorAll('button')].find((x) => x.textContent?.includes('Review & complete tutorial'));
  return (b && !b.disabled) || document.querySelector('.pipeline li.error');
}, null, { timeout: 600000 });
await shot('02-extract');
if (await page.locator('.pipeline li.error').count()) {
  console.log('ERROR', await page.locator('.pipeline li.error').allTextContents());
  process.exit(1);
}
await review.click();

// P4.1 edit a step
await page.locator('.step-edit textarea').first().waitFor();
await page.locator('.step-edit textarea').first().fill('Add the flour, salt and sugar to a mixing bowl');
await shot('03-steps');
await page.getByRole('button', { name: 'Done, next →' }).click();
// P4.2 choose a thumbnail
await page.locator('.thumb-row .frame').nth(1).click();
await shot('04-thumbnails');
await page.getByRole('button', { name: 'Done, next →' }).click();
// P4.3 add object and toggle a link
await page.getByPlaceholder('add an object').fill('ladle');
await page.getByRole('button', { name: '+ Add object' }).click();
await page.locator('.matrix tbody tr').last().locator('input[type=checkbox]').nth(5).check();
await shot('05-objects');
await page.getByRole('button', { name: 'Done, next →' }).click();
// P4.4 choose an object image
await page.locator('.thumb-row').first().locator('.frame').last().click();
await page.waitForTimeout(500);
await shot('06-object-images');
await page.getByRole('button', { name: 'Done, next →' }).click();
// P4.5 crop
const canvas = page.locator('.crop-canvas');
await canvas.waitFor();
const bb = await canvas.boundingBox();
await page.mouse.move(bb.x + bb.width * 0.1, bb.y + bb.height * 0.3);
await page.mouse.down();
await page.mouse.move(bb.x + bb.width * 0.4, bb.y + bb.height * 0.8, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(500);
await shot('07-crop');
await page.getByRole('button', { name: 'Done, next →' }).click();
// P4.6/7 dependencies: add an edge via checkbox
await page.locator('.graph').waitFor();
// last step depends on step 1 (a forward edge, never a cycle)
const forward = page.locator('table.matrix tr').last().locator('.dep-check input').first();
if (!(await forward.isChecked())) await forward.check();
await shot('08-deps');
await page.getByRole('button', { name: 'Done, next →' }).click();
// P4.8 tutorial
await page.locator('.tutorial').waitFor();
await shot('09-tutorial');
await page.screenshot({ path: '.tmp-e2e/10-tutorial-full.png', fullPage: true });
const summary = await page.evaluate(() => ({
  steps: document.querySelectorAll('.tstep').length,
  objects: document.querySelectorAll('.tutorial .obj').length,
  withImages: document.querySelectorAll('.tutorial .obj img').length,
  thumbs: document.querySelectorAll('.tstep .thumb img').length,
}));
console.log('tutorial', summary);
await browser.close();
