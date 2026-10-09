// UI walkthrough of processes 1, 2, 3, 4 and 6 against a running server (default http://localhost:3021).
// usage: node scripts/ui-smoke.mjs <reference-image> [outdir]
import { chromium } from 'playwright';
const [img, outDir = 'data/check'] = process.argv.slice(2);
const base = process.env.BASE_URL ?? 'http://localhost:3021';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();
const shot = (n) => page.screenshot({ path: `${outDir}/${n}.png` });

// Process 1
await page.setInputFiles('.file-drop input', img);
await page.getByRole('button', { name: /^All$/ }).first().waitFor({ timeout: 300_000 });
await shot('ui1-analysis');
await page.getByRole('button', { name: /^All$/ }).first().click();
await page.getByRole('button', { name: /Add to mood board/ }).click();
console.log('P1 notes on board:', await page.locator('.note').count());
// human modify: drag the first note
const note = page.locator('.note').first();
const box = await note.boundingBox();
await page.mouse.move(box.x + 10, box.y + 10);
await page.mouse.down();
await page.mouse.move(box.x + 60, box.y + 300, { steps: 5 });
await page.mouse.up();
// select two notes
await page.locator('.note').nth(1).click();
await page.locator('.note').nth(2).click();
console.log('selected:', await page.locator('.note.selected').count());

// Process 2
await page.getByRole('button', { name: /Keywords/ }).click();
await page.getByRole('button', { name: 'Suggest keywords' }).click();
await page.locator('.chip-rec').first().waitFor({ timeout: 180_000 });
await page.locator('.chip-rec').first().click();
await page.getByRole('button', { name: /Add to mood board \(1\)/ }).click();
console.log('P2 recommended notes:', await page.locator('.note-recommended').count());

// Process 3
await page.locator('.manual-form input').fill('deep sea');
await page.locator('.manual-form button').click();
console.log('P3 manual notes:', await page.locator('.note-manual').count());
await page.locator('.note-recommended').first().click();
await shot('ui2-board');

// Process 4
await page.getByRole('button', { name: 'Use layout' }).click();
await page.getByRole('button', { name: /3 · Merge/ }).click();
await page.getByRole('button', { name: /with layout/ }).click();
await page.locator('.idea').first().waitFor({ timeout: 600_000 });
console.log('P4 ideas:', await page.locator('.idea').count());
await shot('ui3-results');

// Process 6
await page.getByRole('button', { name: 'More sketches' }).first().click();
await page.locator('.more-grid .draft').first().waitFor({ timeout: 600_000 });
console.log('P6 more sketches:', await page.locator('.more-grid .draft').count());
await page.locator('.panel').evaluate((el) => (el.scrollTop = 0));
await shot('ui4-more');
await browser.close();
