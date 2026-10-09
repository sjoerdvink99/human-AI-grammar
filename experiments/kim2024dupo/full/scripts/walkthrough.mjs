// End-to-end walkthrough of all 8 processes against a running server (npm start). Saves screenshots to ./screenshots.
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.URL ?? 'http://localhost:3001';
fs.mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const shot = (n) => page.screenshot({ path: `screenshots/${n}.png` });
const step = (s) => console.log('✓', s);

await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();

// Process 1
await page.getByRole('button', { name: 'Create visualization' }).click();
await page.waitForSelector('.artboard svg');
await shot('1-source');
step('P1 author initial visualization');

// Process 2
await page.getByRole('button', { name: '+ Responsive artboard' }).click();
await page.getByRole('button', { name: /Phone \(portrait\)/ }).click();
await page.waitForSelector('.suggestion.exploration');
await page.waitForTimeout(500);
const nEx = await page.locator('.suggestion.exploration').count();
await shot('2-exploration');
step(`P2 explore: ${nEx} exploration suggestions`);

// Process 3
await page.locator('.suggestion.exploration').first().getByRole('button', { name: 'See similar' }).click();
await page.waitForSelector('.suggestion.alteration');
await page.getByRole('button', { name: 'More similar' }).click();
await page.waitForFunction(() => document.querySelectorAll('.alt-round').length >= 2 || document.body.innerText.includes('No further alterations'));
const nAlt = await page.locator('.suggestion.alteration').count();
await shot('3-alteration');
step(`P3 alteration: ${nAlt} alteration suggestions over 2 rounds`);

// Process 5 (branch an alteration)
await page.locator('.suggestion.alteration').first().getByRole('button', { name: 'Branch' }).click();
const nBoards = await page.locator('.artboard').count();
step(`P5 branch: ${nBoards} artboards`);

// Process 4 (apply exploration suggestion)
await page.locator('.suggestion.exploration').first().getByRole('button', { name: 'Apply' }).click();
await page.waitForTimeout(400);
const vlabel = await page.locator('.artboard.active .artboard-head').innerText();
await shot('4-applied');
step(`P4 apply: active artboard header "${vlabel.replace(/\n/g, ' ')}"`);

// Process 8 (hide)
const before = await page.locator('.suggestion.exploration').count();
await page.locator('.suggestion.exploration').nth(1).getByRole('button', { name: 'Hide' }).click();
const after = await page.locator('.suggestion.exploration').count();
const hiddenTxt = await page.locator('.history li').first().innerText();
step(`P8 hide: ${before} -> ${after} suggestions; history: ${hiddenTxt.split('\n')[0]}`);
await page.getByRole('button', { name: /Search again/ }).click();
await page.waitForSelector('.suggestion.exploration');
await page.locator('.history li').first().getByRole('button', { name: 'Unhide' }).click();
step('P8 unhide via history');

// Process 6 (manual edit by dragging an annotation, propagated to unlocked artboards)
await page.locator('.artboard').first().click({ position: { x: 20, y: 10 } });
await page.waitForTimeout(300);
const ann = page.locator('.artboard.active .ann-text.draggable').first();
const box = await ann.boundingBox();
if (box) {
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40, { steps: 5 });
  await page.mouse.up();
}
await page.waitForTimeout(400);
const log = await page.locator('.edit-log li').first().innerText().catch(() => '(none)');
step(`P6 manual edit: ${log.replace(/\n/g, ' ')}`);

// Process 7 (quick edits)
const qn = await page.locator('.quick-edit').count();
await shot('6-quick-edits');
if (qn) {
  await page.locator('.quick-edit').first().getByRole('button', { name: 'Preview' }).click();
  await page.waitForTimeout(300);
  await shot('7-quick-edit-preview');
  await page.locator('.quick-edit').first().getByRole('button', { name: 'Apply to unlocked' }).click();
}
const log2 = await page.locator('.edit-log li').first().innerText().catch(() => '(none)');
step(`P7 quick edits: ${qn} offered; applied → ${log2.replace(/\n/g, ' ')}`);

await page.getByRole('button', { name: /Under the hood/ }).click();
await shot('8-under-the-hood');

console.log(errors.length ? `Console errors:\n${errors.join('\n')}` : 'No console errors');
await browser.close();
