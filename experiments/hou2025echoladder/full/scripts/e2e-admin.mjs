// Drives process 1 in a headless browser: render thumbnails, annotate all assets.
import { chromium } from 'playwright';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
page.on('pageerror', (e) => console.log('pageerror:', e.message));
await page.goto('http://localhost:5173/admin.html');
await page.click('#annotate');
await page.waitForFunction(() => /annotated (\d+)\/\1$/.test(document.querySelector('#progress').textContent), null, { timeout: 900000 });
console.log(await page.textContent('#progress'));
await page.screenshot({ path: '/tmp/admin.png', fullPage: true });
await browser.close();
