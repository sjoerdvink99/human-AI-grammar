// End-to-end walkthrough of all seven processes in a headless browser.
// Usage: node scripts/e2e.mjs <portrait image> [base url]
// Requires the server to be running (npm run build && npm start). Calls the real model CLI.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [portrait, base = 'http://localhost:8787'] = process.argv.slice(2);
if (!portrait) { console.error('usage: node scripts/e2e.mjs <portrait.jpg> [url]'); process.exit(1); }
const out = 'e2e-shots';
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[browser]', m.text().slice(0, 200)); });
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const waitIdle = async (label, timeout = 600_000) => {
  const t0 = Date.now();
  await page.waitForFunction(() => !document.querySelector('.busy-banner'), null, { timeout, polling: 1000 });
  const err = await page.locator('aside .error:visible').allTextContents();
  console.log(`${label}: ${((Date.now() - t0) / 1000).toFixed(0)}s`, err.length ? `ERROR ${err}` : 'ok');
  return !err.length;
};

await page.goto(base);
await page.waitForSelector('.conn.on');

// Process 1: two participants join from the same image (two "video feeds").
for (const name of ['Ada', 'Grace']) {
  await page.fill('input[placeholder="Your name"]', name);
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('text=Join with image/video…')]);
  await chooser.setFiles(portrait);
  await page.waitForTimeout(500);
}
const t0 = Date.now();
await page.waitForFunction(() => document.querySelectorAll('.status.ok').length >= 2 || document.querySelector('.status.bad'), null, { timeout: 600_000, polling: 1000 });
console.log('process 1:', ((Date.now() - t0) / 1000).toFixed(0) + 's', await page.locator('.status').allTextContents());
await shot('1-prepared');

// Process 2
await page.click('nav >> text=Generate');
await page.fill('textarea[placeholder="e.g. weekly design critique"]', 'weekly design critique');
await page.fill('input[placeholder="e.g. cozy mountain cabin"]', 'cozy mountain cabin');
await page.click('text=Generate environment');
await page.waitForTimeout(1500);
await waitIdle('process 2');
await shot('2-generated');
await page.locator('canvas.stage').screenshot({ path: `${out}/prior.png` });

// Process 6: drag a participant, then auto-arrange.
await page.click('nav >> text=Placement');
const box = await page.locator('canvas.stage').boundingBox();
await page.mouse.move(box.x + box.width * 0.33, box.y + box.height * 0.75);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.45, box.y + box.height * 0.7, { steps: 8 });
await page.mouse.up();
await page.check('text=Show foreground objects');
await page.waitForTimeout(500);
await shot('6a-dragged');
await page.click('text=Auto-arrange around furniture').catch(() => console.log('auto-arrange disabled (no foreground objects)'));
await page.waitForTimeout(500);
await shot('6b-auto');
await page.uncheck('text=Show foreground objects');

// Process 4
await page.click('nav >> text=Restyle');
await page.fill('textarea[placeholder^="e.g. same room"]', 'same room at night, lit by lanterns and a glowing fireplace');
await page.click('aside button.primary:has-text("Restyle")');
await page.waitForTimeout(1500);
await waitIdle('process 4');
await shot('4-restyled');

// Process 5
await page.click('nav >> text=Edit region');
await page.mouse.move(box.x + box.width * 0.05, box.y + box.height * 0.1);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.45, { steps: 6 });
await page.mouse.up();
await page.fill('textarea[placeholder^="e.g. add a potted fern"]', 'add a large framed painting of mountains');
await page.click('text=Apply edit');
await page.waitForTimeout(1500);
await waitIdle('process 5');
await shot('5-edited');

// Process 3
await page.click('nav >> text=From image');
await page.locator('aside input[type=file]').setInputFiles(`${out}/prior.png`);
await page.waitForTimeout(800);
await page.locator('aside div:not([hidden]) textarea').first().fill('team retrospective');
await page.locator('aside div:not([hidden]) input:not([type])').first().fill('scandinavian loft');
await page.click('text=Generate from image');
await page.waitForTimeout(1500);
await waitIdle('process 3');
await shot('3-from-image');

// Process 7
await page.click('nav >> text=History');
const n = await page.locator('aside .gallery .thumb:visible').count();
console.log('history entries:', n);
if (n) await page.locator('aside .gallery .thumb:visible').last().click();
await page.waitForTimeout(1500);
await shot('7-restored');

await browser.close();
