// Walks processes 2–8 once in a headless browser (typed request instead of the microphone).
import { chromium } from 'playwright';
const SHOTS = new URL('../shots/', import.meta.url).pathname;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
page.on('pageerror', (e) => console.log('pageerror:', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('console:', m.text()));
const count = () => page.evaluate(() => document.querySelectorAll('#viewport canvas').length);
await page.goto('http://localhost:5173/');
await page.waitForSelector('.preview');
console.log('canvas', await count());
await page.screenshot({ path: SHOTS + '1-start.png' });

// Process 2
await page.fill('#request', process.argv[2] || 'Turn this into a cosy reading corner with a lamp and a plant');
await page.click('#request-form button[type=submit]');
await page.waitForSelector('.widget', { timeout: 300000 });
console.log('suggestions:', await page.$$eval('.w-title', (e) => e.map((x) => x.textContent)));
await page.waitForFunction(() => !document.querySelector('.widget.translating'), null, { timeout: 400000 });
console.log('status:', await page.$$eval('.w-status', (e) => e.map((x) => x.textContent.trim())));
await page.$$eval('details', (ds) => ds.forEach((d) => (d.open = true)));
console.log('actions:', await page.$$eval('.w-actions li', (e) => e.map((x) => x.textContent)));
await page.screenshot({ path: SHOTS + '2-suggestions.png' });

// Process 4: apply suggestion 1 and 2
const objs = () => page.evaluate(() => fetch('/api/scene').then((r) => r.json()).then((s) => s.objects.map((o) => o.id)));
await page.click('.round .widget >> nth=0 >> [data-act=toggle]');
await page.waitForTimeout(1200);
console.log('after apply 1:', await objs());
await page.screenshot({ path: SHOTS + '3-applied1.png' });
await page.click('.round .widget >> nth=1 >> [data-act=toggle]');
await page.waitForTimeout(1200);
console.log('after apply 2:', await objs());
// Process 6: undo 1
await page.click('.round .widget >> nth=0 >> [data-act=toggle]');
await page.waitForTimeout(1200);
console.log('after undo 1:', await objs());
// Process 5: regenerate 2 (applied)
await page.click('.round .widget >> nth=1 >> [data-act=regen]');
await page.waitForFunction(() => !document.querySelector('.widget.regenerating'), null, { timeout: 400000 });
console.log('after regen 2:', await page.$$eval('.w-status', (e) => e.map((x) => x.textContent.trim())), await objs());
await page.click('.round .widget >> nth=1 >> [data-act=toggle]');
await page.waitForTimeout(1200);
console.log('after re-apply 2:', await objs());
await page.screenshot({ path: SHOTS + '4-regen.png' });

// Process 8: manual add
await page.click('.cats button >> text=plant');
await page.click('.preview >> nth=0');
await page.waitForTimeout(500);
console.log('after manual add:', await objs(), 'selected:', await page.textContent('.insp-head'));
// Process 7: manual modify via inspector + click-select in viewport
await page.fill('#inspector input[data-key=rotation][data-i="1"]', '45');
await page.dispatchEvent('#inspector input[data-key=rotation][data-i="1"]', 'change');
await page.selectOption('#inspector select', 'glossy');
await page.waitForTimeout(1200); // scene autosave is debounced
console.log('modified:', await page.evaluate(() => fetch('/api/scene').then((r) => r.json()).then((s) => s.objects.at(-1))));
await page.keyboard.press('Escape');
const vp = await page.$('#viewport');
const box = await vp.boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await page.waitForTimeout(300);
console.log('clicked centre selects:', await page.textContent('#inspector .insp-head').catch(() => 'none'));
await page.click('#inspector [data-act=delete]').catch(() => {});
await page.waitForTimeout(1200);
console.log('after delete:', await objs());
await page.screenshot({ path: SHOTS + '5-final.png' });
await browser.close();
