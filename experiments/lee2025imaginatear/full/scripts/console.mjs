// Dev helper: print console errors on page load.
const [pw, exe] = process.argv.slice(2);
const { chromium } = await import(pw);
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message));
page.on('console', (m) => console.log('console', m.type(), m.text().slice(0, 300)));
page.on('requestfailed', (r) => console.log('reqfail', r.url()));
await page.goto('http://localhost:5173/');
await page.waitForTimeout(4000);
console.log('status:', await page.textContent('#status'));
console.log('webgl:', await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2')));
await browser.close();
