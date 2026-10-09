// Browser walk-through of processes 2 → 4 → 3 against a running dev server (npm run dev).
// Uses real model calls. Usage: node scripts/e2e-walkthrough.mjs [outDir]
import { chromium } from 'playwright';
const out = process.argv[2] ?? '.';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1500, height: 1100 } });
p.on('pageerror', (e) => console.log('PAGEERR', e.message));
await p.goto('http://localhost:5173');
await p.waitForTimeout(1500);
await p.click('text=Run assessment'); // process 2
await p.waitForSelector('.check-row', { timeout: 300000 });
await p.screenshot({ path: `${out}/p2.png`, fullPage: true });
const ids = await p.$$eval('.check-row', (g) => g.map((x) => x.getAttribute('data-check')));
console.log('r11 checks', ids);
await p.click(`.check-row[data-check="${ids.includes('zero_baseline') ? 'zero_baseline' : ids[0]}"]`); // r18
await p.waitForSelector('.fix');
await p.click('.fix .chip >> nth=0'); // r19 from a suggestion
await p.click('text=Apply fix & re-check'); // process 4
await p.waitForSelector('.versions button >> nth=1', { timeout: 120000 });
await p.click('.stars button >> nth=3'); // process 3
await p.click('text=Save label');
await p.waitForSelector('text=Saved');
await p.screenshot({ path: `${out}/p4.png`, fullPage: true });
console.log(await p.$$eval('.versions button', (bs) => bs.map((x) => x.textContent)));
console.log(await p.$$eval('.stepper li', (l) => l.map((x) => x.className + ':' + x.textContent)));
await b.close();
