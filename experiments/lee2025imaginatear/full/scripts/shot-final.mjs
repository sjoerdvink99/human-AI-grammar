// Dev helper: localize, look toward the fountain from the south, screenshot.
const [pw, exe] = process.argv.slice(2);
const { chromium } = await import(pw);
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await page.goto('http://localhost:5173/');
await page.waitForTimeout(2500);
await page.click('#btn-localize');
await page.waitForFunction(() => /Localized|failed/.test(document.getElementById('status').textContent), null, { timeout: 60000 });
// walk backwards a bit for an overview
await page.keyboard.down('s'); await page.waitForTimeout(900); await page.keyboard.up('s');
await page.mouse.move(640, 300); await page.mouse.down(); await page.mouse.move(700, 300, { steps: 5 }); await page.mouse.up();
await page.waitForTimeout(800);
await page.screenshot({ path: new URL('../data/shots/7-final.png', import.meta.url).pathname });
await browser.close();
