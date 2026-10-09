// End-to-end walkthrough of every process in a headless browser. Requires `npm run dev` running.
import { chromium } from 'playwright';
const out = process.argv[2] || '/tmp';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 850 } });
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
await page.goto('http://localhost:5173');
await page.evaluate(() => localStorage.clear());
await page.reload();
const t0 = Date.now();
// process 1
await page.waitForFunction(() => /assets labelled|failed/.test(document.querySelector('#libstatus').textContent), null, { timeout: 300000 });
console.log('P1', await page.textContent('#libstatus'), `${(Date.now() - t0) / 1000}s`);
console.log('labels shown:', await page.$$eval('.preview span', (s) => s.map((x) => x.textContent).join(' | ')));
await page.screenshot({ path: `${out}/1-library.png` });
// process 2 (typed request, transcriber unavailable headless)
await page.fill('#request', 'make this a cozy reading corner with good lighting');
await page.click('#ask');
await page.waitForSelector('.card', { timeout: 200000 });
console.log('P2 suggestions:', await page.$$eval('.card .title', (s) => s.map((x) => x.textContent)));
await page.waitForFunction(() => !document.querySelector('.ops .spinner'), null, { timeout: 300000 });
console.log('P2/P3 actions:', await page.$$eval('.card .ops', (s) => s.map((x) => x.textContent.trim())));
await page.screenshot({ path: `${out}/2-suggestions.png` });
// process 4 apply
const n0 = await page.evaluate(() => JSON.parse(localStorage.scene).objects.length);
await page.click('.card button[data-a=apply]:not([disabled])');
const n1 = await page.evaluate(() => JSON.parse(localStorage.scene).objects.length);
console.log('P4 objects', n0, '->', n1, 'applied badges:', await page.$$eval('.badge', (b) => b.length));
await page.screenshot({ path: `${out}/3-applied.png` });
// process 6 undo
await page.click('.card.applied button[data-a=undo]');
console.log('P6 objects after undo', await page.evaluate(() => JSON.parse(localStorage.scene).objects.length));
// process 5 regenerate
await page.click('.card:nth-child(2) button[data-a=regen]');
await page.waitForFunction(() => !document.querySelector('.ops .spinner'), null, { timeout: 300000 });
console.log('P5 version label:', await page.$$eval('.ver', (v) => v.map((x) => x.textContent)), await page.textContent('.card:nth-child(2) .ops'));
// process 8 manual add
await page.click('.cat[data-c=lighting]');
await page.click('.gallery .preview');
console.log('P8 objects', await page.evaluate(() => JSON.parse(localStorage.scene).objects.map((o) => o.name)));
// process 7 select + modify
const box = await page.$('#viewport canvas').then((c) => c.boundingBox());
for (let dy = -120; dy <= 120 && !(await page.$('#ocolor')); dy += 20) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2 + dy);
const sel = await page.$('#oname') && (await page.inputValue('#oname'));
await page.$eval('#ocolor', (e) => { e.value = '#ff0000'; e.dispatchEvent(new Event('change')); });
console.log('P7 selected', sel, '->', await page.evaluate((n) => JSON.parse(localStorage.scene).objects.find((o) => o.name === n)?.color, sel));
await page.screenshot({ path: `${out}/4-final.png` });
await browser.close();
