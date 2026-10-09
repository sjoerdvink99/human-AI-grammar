// End-to-end walk through all six processes against a running server (default http://localhost:8787,
// production build). Uses real model calls. Usage: npm run build && npm start & node scripts/e2e.mjs
import { chromium } from 'playwright';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const shot = (page, name) => page.screenshot({ path: `tmp/${name}.png` });
const log = (...a) => console.log('•', ...a);

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
page.on('pageerror', (e) => console.error('PAGE ERROR', e));

await page.goto(BASE);
await page.getByRole('button', { name: 'Load sample essay' }).first().click();
await page.waitForSelector('.page img');
const info = await page.evaluate(() => {
  const d = window.__systemx;
  return { pages: d.pageImages.length, words: d.wordPositions.length, text: d.documentText.slice(0, 120), alot: d.wordPositions.filter((w) => w.text === 'alot') };
});
log('process 1 translate:', info.pages, 'pages,', info.words, 'words;', JSON.stringify(info.text));

// Process 1: draw a circle around the first "alot" (two strokes: a circle and a "sp" squiggle in the margin).
const target = info.alot[0];
const box = await page.locator(`.page[data-page="${target.page}"] svg`).boundingBox();
const toScreen = (x, y) => [box.x + x * box.width, box.y + y * box.height];
await page.locator(`.page[data-page="${target.page}"]`).scrollIntoViewIfNeeded();
const box2 = await page.locator(`.page[data-page="${target.page}"] svg`).boundingBox();
Object.assign(box, box2);
const cx = target.x + target.w / 2, cy = target.y + target.h / 2, rx = target.w * 0.75, ry = target.h * 1.1;
let [sx, sy] = toScreen(cx + rx, cy);
await page.mouse.move(sx, sy);
await page.mouse.down();
for (let i = 1; i <= 40; i++) {
  const a = (i / 40) * 2 * Math.PI;
  const [x, y] = toScreen(cx + rx * Math.cos(a), cy + ry * Math.sin(a));
  await page.mouse.move(x, y);
}
await page.mouse.up();
log('process 1 generate+compose: clusters =', await page.locator('.cluster').count());

// Process 2: select mode, tap the annotation.
await page.getByRole('button', { name: /Select/ }).click();
[sx, sy] = toScreen(cx + rx, cy);
await page.mouse.click(sx, sy);
await page.waitForSelector('.purpose-panel');
await page.waitForSelector('.purpose-panel .option', { timeout: 180_000 });
const chips = await page.locator('.chip').allTextContents();
const options = await page.locator('.purpose-panel .option').allTextContents();
log('process 2 assign:', chips, '| marked:', await page.locator('.marked').textContent());
log('process 2 model_1 options:', options);
await shot(page, 'e2e-1-purpose');

// Confirm the option most related to spelling, else the first.
const choice = options.find((o) => /spell|a lot/i.test(o)) ?? options[0];
await page.locator('.purpose-panel .option', { hasText: choice }).first().click();
await page.waitForSelector('.confirmed');
const history = await (await fetch(`${BASE}/api/history`)).json();
log('process 2 specify+modify: confirmed', JSON.stringify(choice), '| history size', history.history.length);

// Process 3: wait for highlights.
await page.waitForSelector('.job-done, .job-error', { timeout: 240_000 });
log('process 3:', await page.locator('.jobs li').first().textContent());
const hlCount = await page.locator('.hl').count();
log('process 3 highlights:', hlCount);
await shot(page, 'e2e-2-highlights');
if (!hlCount) { await browser.close(); process.exit(1); }

// Process 4: tap the first highlight, read feedback, rate helpful.
await page.locator('.hl').first().scrollIntoViewIfNeeded();
let hb = await page.locator('.hl').first().boundingBox();
await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
await page.waitForSelector('.popover');
log('process 4 extract feedback_text:', await page.locator('.feedback-text').textContent());

// Process 5: reply.
await page.locator('.reply input').fill('Good catch, keep this one.');
await page.locator('.reply button').click();
log('process 5 thread:', await page.locator('.thread li').allTextContents());
await shot(page, 'e2e-3-popover');

await page.getByRole('button', { name: /Helpful/ }).click();
log('process 4 rating: helpful highlights =', await page.locator('.hl-helpful').count());
if (hlCount > 1) {
  await page.locator('.hl-pending').first().scrollIntoViewIfNeeded();
  hb = await page.locator('.hl-pending').first().boundingBox();
  await page.mouse.click(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.getByRole('button', { name: /Reject/ }).click();
  log('process 4 reject: highlights now', await page.locator('.hl').count());
}

// Process 6: scrollbar markers, click the first manual one.
const kinds = await page.locator('.marker').evaluateAll((ms) => ms.map((m) => m.className.replace('marker ', '')));
log('process 6 markers:', kinds);
await page.locator('.doc-scroll').evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
await page.waitForTimeout(400);
await page.locator('.marker-manual').first().click();
await page.waitForTimeout(800);
log('process 6 navigate: scrollTop =', await page.locator('.doc-scroll').evaluate((el) => el.scrollTop), 'flash =', await page.locator('.flash').count());
await shot(page, 'e2e-4-navigate');
await browser.close();
