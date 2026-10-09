// Walk through every process once in a real browser (needs `npm run dev` running).
// Usage: npx tsx tests/e2e-walkthrough.mts [actionLimit]
import { chromium, type Page } from 'playwright';

const URL = process.env.APP_URL ?? 'http://localhost:5173';
const limit = Number(process.argv[2] ?? 3);
const shots = process.env.SHOTS ?? '/tmp';

/** Screen coordinates of a character line at time index t (in the main canvas). */
async function linePoint(page: Page, char: string, t: number) {
  return page.evaluate(({ char, t }) => {
    const svg = document.querySelector('.canvas:not(.small) svg') as SVGSVGElement;
    const path = svg.querySelector(`[data-char="${char}"] path:last-child`) as SVGPathElement;
    const total = path.getTotalLength();
    const targetX = t * 84;
    let best = { x: 0, y: 0, d: Infinity };
    for (let l = 0; l <= total; l += 2) {
      const p = path.getPointAtLength(l);
      const d = Math.abs(p.x - targetX);
      if (d < best.d) best = { x: p.x, y: p.y, d };
    }
    const pt = svg.createSVGPoint();
    pt.x = best.x;
    pt.y = best.y;
    const s = pt.matrixTransform(svg.getScreenCTM()!);
    const scale = svg.getScreenCTM()!.a;
    return { x: s.x, y: s.y, scale };
  }, { char, t });
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 8) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
await page.goto(URL);
await page.waitForSelector('[data-char]');
const constraintCount = () => page.locator('aside.right .listitem').count();

// Process 1 — specify edit gesture (reorder) -> translate -> execute
await page.getByRole('button', { name: /Reorder/ }).click();
const a = await linePoint(page, 'tobin', 1);
const b = await linePoint(page, 'mara', 1);
await drag(page, a, { x: a.x, y: Math.max(a.y, b.y) + 8 * b.scale });
console.log('after reorder, constraints =', await constraintCount());
// bend
await page.getByRole('button', { name: /Bend/ }).click();
const w = await linePoint(page, 'old_wick', 4);
await drag(page, w, { x: w.x, y: w.y + 60 });
// straighten (click = whole line)
await page.getByRole('button', { name: /Straighten/ }).click();
const e = await linePoint(page, 'elsie', 3);
await drag(page, e, e, 1);
console.log('after bend+straighten, constraints =', await constraintCount());
// region select + sketch + apply
await page.getByRole('button', { name: /Select region/ }).click();
const r0 = await linePoint(page, 'rook', 2);
const r1 = await linePoint(page, 'rook', 6);
await drag(page, { x: r0.x - 20, y: r0.y - 15 }, { x: r1.x + 20, y: r1.y + 15 });
const sx0 = r0.x - 10;
const sx1 = r1.x + 10;
await page.mouse.move(sx0, r0.y);
await page.mouse.down();
for (let i = 0; i <= 20; i++) await page.mouse.move(sx0 + ((sx1 - sx0) * i) / 20, r0.y + 40 * Math.sin((i / 20) * Math.PI));
await page.mouse.up();
await page.getByRole('button', { name: 'Apply reshape' }).click();
console.log('tag:', await page.locator('.tag').first().textContent());
await page.screenshot({ path: `${shots}/p1-shape.png` });

// Process 2 — agent_trigger -> model select / tool execute loop
await page.getByRole('button', { name: /AI suggestions/ }).first().click();
await page.locator('input[type=number]').fill(String(limit));
await page.getByRole('button', { name: /Suggest alternatives/ }).click();
await page.waitForFunction((n) => document.querySelectorAll('.gallery .card:not(.placeholder)').length >= n && !document.querySelector('.card.placeholder'), limit, { timeout: 60_000 * limit });
console.log('suggestions:', await page.locator('.gallery .card-head').allTextContents());
const err = await page.locator('aside .error').allTextContents();
if (err.length) console.log('agent error:', err);
await page.screenshot({ path: `${shots}/p2-suggest.png`, fullPage: true });

// Process 3 — select suggestion, refine, style
await page.locator('.gallery .card').nth(limit - 1).click();
await page.waitForSelector('text=Refine geometry');
await page.getByRole('button', { name: /Straighten/ }).click();
const m = await linePoint(page, 'mara', 2);
await drag(page, m, m, 1);
console.log('refinement constraints:', await page.locator('aside.left .listitem').count());
await page.getByRole('button', { name: /Line style/ }).click();
const t1 = await linePoint(page, 'tobin', 3);
await page.mouse.click(t1.x, t1.y);
await page.locator('.style-panel input[type=color]').first().fill('#000000');
await page.locator('.style-panel select').first().selectOption('dashed');
await page.getByRole('button', { name: /Relationship/ }).click();
const ra = await linePoint(page, 'tobin', 4);
await page.mouse.click(ra.x, ra.y);
const rb = await linePoint(page, 'rook', 5);
await page.mouse.click(rb.x, rb.y);
await page.getByRole('button', { name: /Icon/ }).click();
const ic = await linePoint(page, 'elsie', 6);
await page.mouse.click(ic.x, ic.y - 25);
await page.getByRole('button', { name: /Text/ }).click();
await page.locator('.style-panel input[type=text]').fill('The storm');
await page.mouse.click(ic.x - 40, ic.y + 60);
console.log('relationships:', await page.locator('.style-panel .listitem').count());
await page.screenshot({ path: `${shots}/p3-final.png` });
const dl = page.waitForEvent('download');
await page.getByRole('button', { name: 'Export SVG' }).click();
console.log('exported', (await dl).suggestedFilename());

console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
