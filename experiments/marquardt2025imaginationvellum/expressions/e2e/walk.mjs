// End-to-end walkthrough of every process against a running server (real model calls).
// Usage: npm run build && PORT=8799 npm start   (in another shell)   then: node e2e/walk.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const URL = process.env.URL ?? 'http://localhost:8799';
const out = new globalThis.URL('./screens/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();
const box = await page.locator('svg.board').boundingBox();
const at = (x, y) => ({ x: box.x + x, y: box.y + y });
const tool = (name) => page.locator('nav.toolbar button', { hasText: name }).click();
async function drag(pts) {
  const p0 = at(...pts[0]);
  await page.mouse.move(p0.x, p0.y); await page.mouse.down();
  for (const [x, y] of pts.slice(1)) { const p = at(x, y); await page.mouse.move(p.x, p.y, { steps: 8 }); }
  await page.mouse.up();
}
async function click(x, y) { const p = at(x, y); await page.mouse.click(p.x, p.y); }
const waitIdle = async (label) => {
  const t = Date.now();
  await page.waitForTimeout(300);
  await page.waitForFunction(() => !document.querySelector('.busy'), null, { timeout: 300000 });
  const errs = await page.locator('text=error — select to retry').count();
  const toast = await page.locator('.toast').innerText().catch(() => '');
  console.log(`${label}: done in ${((Date.now() - t) / 1000).toFixed(0)}s, errors on board: ${errs}${toast ? `, toast: ${toast}` : ''}`);
};
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
const boardSketches = () => page.evaluate(() => JSON.parse(localStorage.getItem('system-x-state-v1')).board.sketches
  .map((s) => ({ id: s.id, x: s.x, y: s.y, w: s.w, h: s.h, kind: s.provenance.kind, err: s.error })));

await page.locator('input[type=range]').fill('2');
// P1 compose: draw a house-ish shape
await tool('Draw');
await drag([[80, 260], [80, 160], [140, 110], [200, 160], [200, 260], [80, 260]]);
await drag([[120, 260], [120, 210], [160, 210], [160, 260]]);
// P1 specify: global + local tags
await page.locator('.inspector input').first().fill('autumn, cozy');
await page.locator('.inspector button', { hasText: 'Add' }).click();
await tool('Local tag');
for (const [x, y, t] of [[420, 120, 'cat'], [760, 120, 'robot'], [600, 420, 'flower']]) {
  await click(x, y); await page.locator('.tag-input').waitFor(); await page.keyboard.type(t); await page.keyboard.press('Enter');
}
await shot('01-canvas');
// P2 region generate
await tool('Region → sketch');
await drag([[60, 90], [220, 280]]);
await page.locator('.popover button', { hasText: 'cartoon' }).click();
await page.locator('.popover button', { hasText: 'Generate' }).click();
// P3 semantic path (runs concurrently)
await tool('Semantic path');
await drag([[420, 180], [600, 200], [760, 180]]);
// P7 stamp
await tool('Stamp');
await click(620, 520);
// P13 expand
await page.locator('button', { hasText: 'Expand tags' }).click();
await waitIdle('P2+P3+P7');
await page.waitForSelector('.augmented', { timeout: 120000 });
console.log('P13 augmented prompt:', (await page.locator('.augmented p').innerText()).slice(0, 100));
await shot('02-generated');

const sketches = await boardSketches();
console.log('sketches', sketches.map((s) => s.kind));
const sem = sketches.find((s) => s.kind === 'semantic');
const reg = sketches.find((s) => s.kind === 'region');
const c = (s) => [s.x + s.w / 2, s.y + s.h / 2];

// P10 redraw + P14 analyze on the region sketch
await tool('Select');
await click(...c(reg));
await page.locator('.inspector button', { hasText: 'Edit & redraw' }).click();
const rb = await page.locator('.redraw-canvas').boundingBox();
await page.mouse.move(rb.x + 40, rb.y + 40); await page.mouse.down();
await page.mouse.move(rb.x + 120, rb.y + 30, { steps: 6 }); await page.mouse.move(rb.x + 160, rb.y + 80, { steps: 6 }); await page.mouse.up();
await page.locator('.modal button', { hasText: 'Redraw' }).click();
await page.waitForTimeout(500);
await shot('05-redraw-pending');
await waitIdle('P10');
console.log('P10 rounds in modal:', await page.locator('.modal .versions img').count());
await page.locator('.modal button', { hasText: 'Done' }).click();
await page.locator('.inspector button', { hasText: 'Analyze' }).click();
await page.waitForFunction(() => { const a = document.querySelector('.analysis p'); return a && !a.textContent.startsWith('…'); }, null, { timeout: 120000 }).catch(() => {});
console.log('P14 analysis:', (await page.locator('.analysis p').innerText().catch(() => 'MISSING')).slice(0, 100));

// P4 transform: select semantic sketch, path toward robot
await tool('Transform path');
await click(...c(sem));
await drag([[sem.x + sem.w + 10, sem.y + 20], [700, 300], [780, 160]]);
// P5 variation
await tool('Variation path');
await click(...c(sem));
await drag([[sem.x + 10, sem.y + sem.h + 10], [400, 600], [300, 700]]);
await waitIdle('P4+P5');
// P6 style
await tool('Style path');
await click(...c(reg));
await drag([[240, 300], [260, 340], [240, 380], [260, 420], [240, 460], [260, 500]]);
// P8 lens: an empty region should be refused, then a real region
await tool('Lens');
await drag([[850, 650], [920, 720]]);
console.log('empty lens toast:', await page.locator('.toast').innerText().catch(() => 'none'));
await waitIdle('P6 + empty lens');
await drag([[60, 90], [230, 290]]);
await waitIdle('P8');
await shot('03-paths');

// P9 remix: two parts from two sketches
await tool('Remix parts');
await drag([[sem.x + 2, sem.y + 2], [sem.x + sem.w / 2, sem.y + sem.h - 2]]);
await drag([[reg.x + reg.w / 2, reg.y + 2], [reg.x + reg.w - 2, reg.y + reg.h - 2]]);
await page.locator('button', { hasText: 'Compose collage' }).click();
await shot('04-composer');
await page.locator('button', { hasText: 'Remix into one sketch' }).click();
await waitIdle('P9');

// P12 provenance on a transformed sketch
const all = await boardSketches();
console.log('final kinds:', all.map((s) => s.kind + (s.err ? '(ERR)' : '')).join(' '));
const tr = all.find((s) => s.kind === 'transform');
await tool('Select');
await click(tr.x + tr.w / 2, tr.y + tr.h / 2);
console.log('P12 provenance nodes:', await page.locator('.prov-sketch, .prov-input').count());
await page.locator('.prov').scrollIntoViewIfNeeded();
await shot('06-provenance');

// P11 timeline → moment → branch
const dots = page.locator('.tl-dot');
console.log('timeline dots:', await dots.count());
await dots.nth(3).click();
await shot('07-moment');
await page.locator('button', { hasText: 'Branch from here' }).click();
console.log('branch rows:', await page.locator('.tl-row').count(), '· sketches on board now:', await page.locator('[data-kind=sketch]').count());
await shot('08-branch');
await browser.close();
