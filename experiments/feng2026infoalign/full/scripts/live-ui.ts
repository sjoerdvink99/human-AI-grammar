// Drives every process through the real UI and the real model backend (needs `npm run dev`).
import { chromium } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('dialog', (d) => d.accept());
await page.goto('http://localhost:5173');
await page.evaluate(() => localStorage.clear());
await page.reload();
const t0 = Date.now();
const log = (s: string) => console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s ${s}`);
await page.getByRole('button', { name: 'Load sample' }).click();
await page.getByRole('button', { name: /Construct story/ }).click();                       // P1.1, P1.2
await page.getByRole('button', { name: /Confirm story & generate/ }).waitFor({ timeout: 300000 });
log('P1 story constructed');
await page.locator('input.piece-title').first().fill('Where Riverton started');           // P1.3
await page.getByRole('button', { name: /Confirm story & generate/ }).click();              // P2.1–2.3
await page.getByRole('button', { name: /Continue to Stylization/ }).waitFor({ timeout: 300000 });
log(`P2 encodings: ${await page.locator('.chip').count()} highlight chips, ${await page.locator('.unit-chart').count()} charts`);
await page.locator('.keyword input').first().fill('bike');                                // P2.4
await page.getByRole('button', { name: /Continue to Stylization/ }).click();               // P3.1 auto
await page.getByRole('button', { name: /Suggest other colors/ }).waitFor({ timeout: 300000 });
await page.getByRole('button', { name: /Suggest other colors/ }).isEnabled();
log('P3.1 style recommended');
await page.waitForFunction(() => !document.querySelector('.task.running'), null, { timeout: 300000 });
await page.getByRole('button', { name: /Suggest other colors/ }).click();                  // P4 loop
await page.waitForSelector('.pal-mini', { timeout: 300000 });
await page.waitForFunction(() => !document.querySelector('.task.running'), null, { timeout: 300000 });
log('P4 refreshed colors');
await page.locator('.fonts select').first().selectOption('Oswald');                       // P3.2
await page.getByRole('button', { name: /generate icons/i }).click();                       // P3.3
await page.waitForSelector('.icon-svg svg', { timeout: 300000 });
log(`P3.3 icons: ${await page.locator('.icon-svg svg').count()}`);
await page.getByRole('button', { name: /Continue to Layout/ }).click();                    // P5.1, P5.2
await page.waitForSelector('.blueprint-card');
log(`P5 blueprints: ${await page.locator('.blueprint-card').count()}`);
await page.getByRole('button', { name: /Use this layout/ }).nth(1).click();                // P5.3 → P6.1
await page.waitForSelector('svg.canvas');
await page.getByRole('button', { name: '+ Text' }).click();                                // P6.2
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export SVG/ }).click()]); // P6.3
await dl.saveAs('scripts/screens/live-infographic.svg');
await page.screenshot({ path: 'scripts/screens/live-canvas.png' });
log('P6 exported');
await browser.close();
