// Manual end-to-end walkthrough of all six processes in a real browser.
// Usage: start the app (PORT=5199 npm run dev) then: node tests/e2e/walkthrough.mjs http://localhost:5199
import { chromium } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const shots = process.argv[3] ?? '/tmp';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
page.on('framenavigated', (f) => { if (f !== page.mainFrame()) console.log('  nav ->', f.url()); });
await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();
const site = page.frameLocator('iframe');
const li = (i) => site.locator(`ul.books > li:nth-child(${i})`);
const log = (...a) => console.log('•', ...a);

// P1: demonstrate
await page.getByRole('button', { name: 'Scrape', exact: true }).click();
for (const i of [1, 2]) { await li(i).locator('h3 a').click(); await li(i).locator('.author').click(); }
await page.getByRole('button', { name: 'Click', exact: true }).click();
await site.locator('a.next').click();
await page.waitForTimeout(500);
await page.getByRole('button', { name: 'Scrape', exact: true }).click();
for (const i of [1, 2]) { await li(i).locator('h3 a').click(); await li(i).locator('.author').click(); }
const expl = await page.locator('.explanation .steps').innerText();
log('explanation:\n' + expl);
await page.getByRole('button', { name: 'Script' }).click();
log('script:\n' + (await page.locator('pre.script').innerText()));
await page.screenshot({ path: `${shots}/p1.png` });

// P2: hover entity
await page.locator('.entity', { hasText: 'title' }).first().hover();
await page.waitForTimeout(300);
log('hover info:', await page.locator('.explanation header .sub').innerText());
log('overlay boxes:', await site.locator('#__sx_entity > div').count());
await page.screenshot({ path: `${shots}/p2.png` });
await page.mouse.move(5, 5);

// P3: step-through
await page.getByRole('button', { name: 'Debug' }).click();
for (let i = 0; i < 6; i++) { await page.getByRole('button', { name: '⏭ Step' }).click(); await page.waitForTimeout(400); }
log('debug current:', (await page.locator('dl.kv').innerText()).replace(/\n/g, ' | '));
log('debug overlay:', await site.locator('#__sx_debug > div').count());
await page.screenshot({ path: `${shots}/p3.png` });
await page.getByRole('button', { name: '■ Stop debugging' }).click();

// P5 + P6: run all
await page.getByRole('button', { name: '▶ Run all' }).click();
await page.getByRole('button', { name: '▶ Run all' }).waitFor({ timeout: 60000 });
log('run result:', await page.locator('.output .toolbar .sub').innerText());
log('alerts tab:', await page.locator('.output .tabs button').nth(2).innerText());
await page.screenshot({ path: `${shots}/p5.png` });

// P4: refine — delete the 2nd author scrape, review, revert
await page.getByRole('button', { name: 'Trace' }).click();
await page.locator('.trace tbody tr').nth(4).getByTitle('Delete').click();
log('review banner:', await page.locator('.review').innerText());
log('changed lines:', await page.locator('.steps li.changed').count());
await page.screenshot({ path: `${shots}/p4.png` });
await page.getByRole('button', { name: /Revert to/ }).click();
log('after revert version:', await page.locator('.version').innerText(), 'trace rows:', await page.locator('.trace tbody tr').count());

// P6 with anomalies: scrape prices instead
await page.getByRole('button', { name: 'Clear' }).click();
await page.getByRole('button', { name: /Keep/ }).click();
await page.locator('input[aria-label=Address]').fill('/sites/books');
await page.getByRole('button', { name: 'Browse', exact: true }).click();
await page.locator('input[aria-label=Address]').press('Enter');
await page.waitForTimeout(600);
log('iframe url after address bar:', page.frames()[1].url());
await page.getByRole('button', { name: 'Scrape', exact: true }).click();
for (const i of [1, 2]) await li(i).locator('.price').click();
await page.getByRole('button', { name: 'Click', exact: true }).click();
await site.locator('a.next').click();
await page.waitForTimeout(500);
await page.getByRole('button', { name: 'Scrape', exact: true }).click();
// item 2 on page 2 has an empty (zero-size) price on purpose; dispatch the click directly
for (const i of [1, 2]) await li(i).locator('.price').dispatchEvent('click');
await page.getByRole('button', { name: '▶ Run all' }).click();
await page.getByRole('button', { name: '▶ Run all' }).waitFor({ timeout: 60000 });
await page.locator('.output .tabs button').nth(2).click();
log('alerts:\n' + (await page.locator('.alerts').innerText()));
await page.getByRole('button', { name: 'Show in trace' }).first().click();
log('focused trace rows:', await page.locator('.trace tr.focus').count());
await page.screenshot({ path: `${shots}/p6.png` });

// P1 with input data on the people finder
await page.getByRole('button', { name: 'Clear' }).click();
await page.getByRole('button', { name: /Keep/ }).click();
await page.locator('.output .tabs button').nth(1).click();
await page.getByRole('button', { name: 'Use sample names' }).click();
await page.getByRole('button', { name: 'People Finder' }).click();
await page.waitForTimeout(800);
for (let r = 0; r < 2; r++) {
  await page.getByRole('button', { name: 'Type', exact: true }).click();
  await site.locator('input.query').click();
  await page.getByRole('button', { name: 'Record' }).click();
  await page.getByRole('button', { name: 'Click', exact: true }).click();
  await site.locator('button.search-button').click();
  await page.waitForTimeout(600);
  await page.getByRole('button', { name: 'Scrape', exact: true }).click();
  await site.locator('tr.person:nth-child(1) td.name').click();
  await site.locator('tr.person:nth-child(2) td.name').click();
}
log('data-driven explanation:\n' + (await page.locator('.explanation .steps').innerText()));
await page.getByRole('button', { name: '▶ Run all' }).click();
await page.getByRole('button', { name: '▶ Run all' }).waitFor({ timeout: 60000 });
await page.locator('.output .tabs button').nth(0).click();
log('data-driven output:\n' + (await page.locator('.output table').innerText()));
await page.screenshot({ path: `${shots}/p1-data.png` });
await browser.close();
