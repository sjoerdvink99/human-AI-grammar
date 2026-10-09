// End-to-end walkthrough of all six processes against a running server (default http://localhost:3001).
// Usage: node scripts/walkthrough.mjs [arxivId]   (screenshots go to ./walkthrough/)
import { chromium } from 'playwright';
import fs from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3001';
const ARXIV = process.argv[2] || '1706.03762';
fs.mkdirSync('walkthrough', { recursive: true });
const shot = (page, name) => page.screenshot({ path: `walkthrough/${name}.png` });
const step = (m) => console.log(`\n== ${m}`);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(BASE);

step('Process 1 — open a paper and save a citing passage as a clip');
await page.fill('.open-bar input', ARXIV);
await page.click('.open-bar button');
await page.waitForSelector('.react-pdf__Page__textContent span', { timeout: 120_000 });
await page.waitForTimeout(1500);
const selected = await page.evaluate(() => {
  const spans = [...document.querySelectorAll('.react-pdf__Page__textContent span')];
  const i = spans.findIndex((s) => /\[\d+(,\s*\d+)*\]/.test(s.textContent || ''));
  if (i < 0) return null;
  const start = spans[Math.max(0, i - 3)];
  const end = spans[i];
  const r = document.createRange();
  r.setStart(start.firstChild || start, 0);
  r.setEnd(end.firstChild || end, (end.textContent || '').length);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  const box = end.getBoundingClientRect();
  document.querySelector('.pdf-scroll').dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: box.right, clientY: box.bottom }));
  return sel.toString();
});
console.log('selected:', selected?.slice(0, 160));
await page.click('.save-clip');
await page.waitForSelector('.toast');
console.log('toast:', await page.textContent('.toast'));
await shot(page, '1-clip');

step('Process 2 — select clips and generate research threads');
// keep only the newest clip selected
const boxes = page.locator('.clip input[type=checkbox]');
const n = await boxes.count();
for (let i = 1; i < n; i++) if (await boxes.nth(i).isChecked()) await boxes.nth(i).uncheck();
if (!(await boxes.nth(0).isChecked())) await boxes.nth(0).check();
await page.click('.clips .sub-head button');
await page.waitForSelector('.stages', { timeout: 10_000 });
await shot(page, '2-progress');
await page.waitForSelector('.thread-tree', { timeout: 600_000 }).catch(async () => {
  console.log('error:', await page.textContent('.threads .panel-body'));
  throw new Error('no threads');
});
console.log('top threads:', await page.locator('.thread-tree > .thread > .thread-row .thread-label').allTextContents());
await shot(page, '2-threads');

step('Process 3 — expand a thread and inspect supporting contexts');
await page.locator('.thread-tree > .thread > .thread-row .thread-label').first().click();
await page.locator('.thread-tree > .thread .thread-body button.link').first().click();
const groups = await page.locator('.thread-tree > .thread').first().locator('.source-group').count();
console.log('source-paper groups:', groups);
await shot(page, '3-evidence');

step('Process 4 — drag a thread and a context card into the outline');
await page.locator('.thread-tree > .thread > .thread-row').nth(1).dragTo(page.locator('.outline-drop'));
await page.locator('.thread-tree .context-card').first().dragTo(page.locator('.outline-drop'));
console.log('outline threads:', await page.locator('.outline-tree > .outline-thread').count(), 'contexts:', await page.locator('.outline-context').count());
await shot(page, '4-outline');

step('Process 5 — edit a label, nest a thread, merge, remove a context');
const label = page.locator('.outline-tree .label-input').first();
await label.fill('My renamed thread');
await label.press('Enter');
await page.locator('.outline-tree .outline-row').first().locator('button[title="Add nested thread"]').click();
await page.click('.outline .sub-head button:has-text("+ Thread")');
const checks = page.locator('.outline-tree > .outline-thread > .outline-row input[type=checkbox]');
await checks.nth(0).check();
await checks.nth(checks.count ? (await checks.count()) - 1 : 1).check();
await page.click('.outline .sub-head button:has-text("Merge")');
const before = await page.locator('.outline-context').count();
await page.locator('.outline-context button').last().click();
console.log('contexts before/after removal:', before, await page.locator('.outline-context').count());
console.log('first label:', await page.locator('.outline-tree .label-input').first().inputValue());
await shot(page, '5-refined');

step('Process 6 — open a reference from the reference list');
await page.click('.tabs button:has-text("References")');
console.log('references:', await page.locator('.ref').count());
await shot(page, '6-references');
await page.click('.seg button:has-text("citing papers")');
await page.locator('.ref').first().click();
await page.waitForSelector('.toast', { timeout: 120_000 });
console.log('toast:', await page.textContent('.toast'));
await page.waitForTimeout(3000);
console.log('reader now shows:', await page.textContent('.paper-meta strong'));
await shot(page, '6-reader');

await browser.close();
