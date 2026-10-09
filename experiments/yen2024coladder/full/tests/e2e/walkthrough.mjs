// End-to-end walkthrough of all 9 processes against a running app (real model calls).
// Usage: node tests/e2e/walkthrough.mjs [url] [screenshotDir]
import { chromium } from 'playwright';
import fs from 'node:fs';

const url = process.argv[2] || 'http://localhost:8787';
const shots = process.argv[3] || '.shots';
fs.mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
let n = 0;
const shot = (name) => page.screenshot({ path: `${shots}/${String(++n).padStart(2, '0')}-${name}.png` });
const step = (s) => console.log(`\n▶ ${s}`);
const blocks = () => page.locator('.block textarea');
const idle = () => page.waitForFunction(() => !document.querySelector('button.primary')?.textContent?.includes('…'), null, { timeout: 180_000 });
const codeText = () => page.evaluate(() => document.querySelector('.cm-content')?.innerText ?? '');
const results = {};
const ok = (k, v) => { results[k] = v; console.log(`  ${v ? '✓' : '✗'} ${k}`); };

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();

step('Process 1 — decompose task into blocks, serialize, generate');
await page.fill('header .task input', 'Simulate noisy linear data, fit a line, and plot it');
await blocks().nth(0).click();
await page.keyboard.type('Create 200 random points x and y = 3x + noise with numpy');
await page.keyboard.press('Alt+Enter');
await page.keyboard.type('Fit a line with np.polyfit and print the slope');
await page.keyboard.press('Alt+Enter');
await page.keyboard.type('Plot the points and the fitted line with matplotlib');
await page.waitForTimeout(300);
await page.click('header button.primary');
await page.waitForTimeout(200);
await idle();
let code = await codeText();
ok('P1 code generated with block markers', code.includes('@block 1') && code.includes('@block 3'));
ok('P1 generation_prompt shown', (await page.locator('.gen-prompt pre').textContent()).includes('[3] (depth 0)'));
await shot('p1-generated');

step('Process 2 — List Steps on block 3');
const before2 = await blocks().count();
await page.locator('.block').nth(2).hover();
await page.locator('.block').nth(2).getByRole('button', { name: 'List steps' }).click();
await page.waitForFunction((c) => document.querySelectorAll('.block textarea').length > c, before2, { timeout: 180_000 }).catch(() => {});
await idle();
ok('P2 child blocks inserted', (await blocks().count()) > before2);
await shot('p2-list-steps');

step('Process 3 — inline completion, accept with Tab, code updates');
const lastIdx = (await blocks().count()) - 1;
await page.locator('.block').nth(lastIdx).hover();
await page.locator('.block').nth(lastIdx).getByRole('button', { name: '+', exact: true }).click();
await page.keyboard.type('Print the R squared of');
const ghost = await page.locator('.ghost').waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
ok('P3 ghost completion shown', ghost);
if (ghost) {
  await shot('p3-ghost');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(200);
  await idle();
  code = await codeText();
  ok('P3 code updated after accepting', /r.?2|r_squared|R²|r2|R\^2|squared/i.test(code));
}
await shot('p3-accepted');

step('Process 4 — next-step recommendations after adding a block, select one');
const recVisible = await page.locator('.recs .rec').first().waitFor({ timeout: 60_000 }).then(() => true).catch(() => false);
ok('P4 recommendations shown', recVisible);
if (recVisible) {
  await shot('p4-recs');
  const recText = await page.locator('.recs .rec .rec-text').first().innerText();
  const countBefore = await blocks().count();
  await page.locator('.recs .rec').first().click();
  await page.waitForTimeout(300);
  await idle();
  const texts = await blocks().evaluateAll((els) => els.map((e) => e.value));
  ok('P4 recommendation added as block', texts.includes(recText) && texts.length === countBefore + 1);
}

step('Process 5 — select a phrase, highlight related prompts and code');
await blocks().nth(0).click();
await page.keyboard.press('Meta+ArrowUp');
for (let i = 0; i < 'Create 200 random points'.length; i++) await page.keyboard.press('Shift+ArrowRight');
const hl = await page.locator('.hl-status', { hasText: 'Related to' }).waitFor({ timeout: 90_000 }).then(() => true).catch(() => false);
ok('P5 highlight view shown', hl && (await page.locator('.cm-hl').count()) > 0);
await shot('p5-highlight');

step('Process 6 — direct code edit propagates to prompt blocks');
await page.locator('.cm-content').click();
await page.keyboard.press('Meta+End');
await page.keyboard.type('\nprint("done")');
await page.locator('.badge.code-edited').first().waitFor({ timeout: 5000 }).catch(() => {});
ok('P6 block flagged as code-edited', (await page.locator('.badge.code-edited').count()) > 0);
await shot('p6-code-edit');

step('Process 7 — modify a prompt, regenerate affected code');
await blocks().nth(0).click();
await page.keyboard.press('Meta+ArrowDown');
await page.keyboard.type(' and a fixed seed of 7');
const pending = await page.locator('button.primary.attention').count();
await page.click('header button.primary');
await page.waitForTimeout(200);
await idle();
code = await codeText();
ok('P7 code regenerated (seed 7)', pending > 0 && /\b7\b/.test(code));
await shot('p7-refined');

step('Process 8 — run in browser Python');
await page.getByRole('button', { name: '▶ Run' }).click();
await page.waitForTimeout(500);
await page.waitForFunction(() => !document.querySelector('.output .shimmer'), null, { timeout: 240_000 });
const imgs = await page.locator('.output img.plot').count();
const out = await page.locator('.output').innerText();
ok('P8 output shown', imgs > 0 || out.includes('done'));
console.log(`  plots: ${imgs}; output: ${out.slice(0, 300).replace(/\n/g, ' | ')}`);
await shot('p8-run');

step('Process 9 — revision history of block 1');
await page.locator('.block').nth(0).hover();
await page.locator('.block').nth(0).getByRole('button', { name: /History/ }).click();
await page.locator('.modal.history').waitFor();
ok('P9 history diff shown', (await page.locator('.modal .diff .add, .modal .diff .del').count()) > 0);
await shot('p9-history');

await browser.close();
const failed = Object.entries(results).filter(([, v]) => !v);
console.log(`\n${Object.keys(results).length - failed.length}/${Object.keys(results).length} checks passed`);
process.exit(failed.length ? 1 : 0);
