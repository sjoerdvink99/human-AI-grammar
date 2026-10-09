// Walks through processes P1–P9 in a headless browser against a running server.
// Usage: npm start (or PORT=3123 npm start), then: BASE=http://localhost:3123 node e2e/walkthrough.mjs
// Requires a Playwright Chromium: npx playwright-core install chromium-headless-shell
import { chromium } from 'playwright-core';

const BASE = process.env.BASE || 'http://localhost:3000';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1400, height: 950 } });
p.on('pageerror', (e) => console.log('PAGEERROR', e.message));
p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
await p.goto(BASE);
await p.evaluate(() => localStorage.clear());
await p.reload();
const T = { timeout: 240000 };
const waitIdle = async (pane) => {
  await p.waitForTimeout(300);
  await p.waitForSelector(`${pane} .busy-veil[hidden]`, { state: 'attached', ...T });
};
const err = async (id) => p.$eval(id, (e) => (e.hidden ? '' : e.textContent));
const ver = async (id) => p.$eval(id, (s) => [...s.options].map((o) => o.text));
const shot = (name) => p.screenshot({ path: new URL(`./${name}.png`, import.meta.url).pathname });
async function selectDoc(start, end) {
  await p.evaluate(([s, e]) => {
    const doc = document.querySelector('#doc');
    const w = document.createTreeWalker(doc, NodeFilter.SHOW_TEXT);
    let n, pos = 0, a = false;
    const r = document.createRange();
    while ((n = w.nextNode())) {
      const L = n.textContent.length;
      if (!a && s <= pos + L) { r.setStart(n, s - pos); a = true; }
      if (a && e <= pos + L) { r.setEnd(n, e - pos); break; }
      pos += L;
    }
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    doc.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, [start, end]);
}

// P1
await p.fill('#text-instruction', 'A short paragraph about tea, then a short paragraph about coffee. No heading.');
await p.click('#p1 button[type=submit]'); await waitIdle('#doc-pane');
console.log('P1', await err('#text-error'), await ver('#text-versions'));

// P2
await selectDoc(0, 30);
console.log('  span', await p.textContent('#span-view'));
await p.fill('#local-instruction', 'rewrite in capitals');
await p.click('#p2 button[type=submit]'); await waitIdle('#doc-pane');
console.log('P2', await err('#text-error'), JSON.stringify((await p.textContent('#doc')).slice(0, 80)));

// P3
await p.click('.tabs[data-for=text-ops] button[data-tab=referential]');
await p.fill('#reference-instruction', 'Swap the order of the paragraphs starting with @1 and @2');
const txt = await p.textContent('#doc');
const paras = txt.split('\n\n').filter((s) => s.trim());
const i1 = txt.indexOf(paras[0]), i2 = txt.indexOf(paras[1]);
await selectDoc(i1, i1 + 15); await p.click('#add-referent');
await selectDoc(i2, i2 + 15); await p.click('#add-referent');
console.log('  chips', await p.$$eval('#referents .chip', (c) => c.map((x) => x.textContent)));
await shot('referents');
await p.click('#p3 button[type=submit]'); await waitIdle('#doc-pane');
console.log('P3', await err('#text-error'), JSON.stringify((await p.textContent('#doc')).slice(0, 80)));

// P4
await p.click('.tabs[data-for=text-ops] button[data-tab=global]');
await p.fill('#global-instruction', 'Shorten to two sentences total; include a "quoted" phrase and end with ...');
await p.click('#p4 button[type=submit]'); await waitIdle('#doc-pane');
console.log('P4', await err('#text-error'), JSON.stringify(await p.textContent('#doc')));

// P5
await p.click('.tabs[data-for=text-ops] button[data-tab=tidy]');
await p.click('#p5 button[type=submit]');
console.log('P5', await ver('#text-versions'), JSON.stringify(await p.textContent('#doc')));

// P6
await p.fill('#image-instruction', 'a simple landscape: blue sky, a yellow sun, a green hill, one house');
await p.click('#p6 button[type=submit]'); await waitIdle('#draw-pane');
console.log('P6', await err('#svg-error'), await p.$$eval('#canvas [data-shape-id]', (e) => e.length), 'shapes');

// P7
const target = (await p.$('#canvas circle[data-shape-id]')) || (await p.$('#canvas [data-shape-id]'));
await target.click({ force: true });
console.log('  shapes', await p.textContent('#shapes-view'));
await shot('shapes');
await p.fill('#image-edit-instruction', 'make it red');
await p.click('#p7 button[type=submit]'); await waitIdle('#draw-pane');
console.log('P7', await err('#svg-error'), await ver('#svg-versions'));

// P8
await p.click('.tabs[data-for=svg-ops] button[data-tab=draw]');
await p.fill('#draw-instruction', 'draw a small pine tree');
const box = await p.$eval('#canvas svg', (s) => { const r = s.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
await p.mouse.click(box.x + box.w * 0.2, box.y + box.h * 0.75);
await p.mouse.click(box.x + box.w * 0.35, box.y + box.h * 0.8);
console.log('  locations', await p.textContent('#locations-view'));
await p.click('#p8 button[type=submit]'); await waitIdle('#draw-pane');
console.log('P8', await err('#svg-error'), 'commands:', await p.$$eval('#commands .chip', (c) => c.map((x) => x.textContent)));

// P9
await p.click('.tabs[data-for=svg-ops] button[data-tab=command]');
await p.mouse.click(box.x + box.w * 0.8, box.y + box.h * 0.8);
await p.click('#p9 button[type=submit]'); await waitIdle('#draw-pane');
console.log('P9', await err('#svg-error'), await ver('#svg-versions'));
await shot('final');
await b.close();
