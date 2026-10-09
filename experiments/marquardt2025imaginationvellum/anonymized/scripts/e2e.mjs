// End-to-end walkthrough of every process against the running app (real model calls).
// Usage: node scripts/e2e.mjs http://localhost:8787 [outdir]
import { chromium } from 'playwright';
import fs from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:8787';
const out = process.argv[3] ?? 'e2e-shots';
fs.mkdirSync(out, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const results = {};

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'make this part brighter' : undefined));
await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();

const boardBox = async () => page.locator('svg.board').boundingBox();
const toScreen = async (x, y) => { const b = await boardBox(); const s = b.width / 1200; return [b.x + x * s, b.y + y * s]; };
const dragOnBoard = async (x1, y1, x2, y2, steps = 8) => {
  const [a, b] = await toScreen(x1, y1); const [c, d] = await toScreen(x2, y2);
  await page.mouse.move(a, b); await page.mouse.down(); await page.mouse.move(c, d, { steps }); await page.mouse.up();
};
const mode = (name) => page.locator('nav.modes button', { hasText: name }).click();
const action = (name) => page.locator('.action-bar button.primary', { hasText: name }).click();
const imageCount = () => page.locator('svg.board image').count();
const bannerError = async () => (await page.locator('.error.banner').count()) ? page.locator('.error.banner').textContent() : null;
const waitJob = async () => {
  await page.waitForTimeout(500);
  await page.waitForFunction(() => !document.querySelector('svg.board .pending'), null, { timeout: 400_000 });
  return bannerError();
};
const step = async (name, fn) => {
  log('▶', name);
  try { const r = await fn(); results[name] = r ?? 'ok'; } catch (e) { results[name] = `FAIL: ${e.message.split('\n')[0]}`; }
  log('  ', results[name]);
  await page.screenshot({ path: `${out}/${Object.keys(results).length.toString().padStart(2, '0')}-${name.replace(/\W+/g, '_')}.png` });
};
const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });

await step('P1 compose + specify', async () => {
  await page.getByRole('button', { name: '+ Text' }).click();
  await page.locator('.inspector textarea').fill('Harbour Festival');
  await page.getByRole('button', { name: '+ Ellipse' }).click();
  await dragOnBoard(540, 380, 980, 620); // move ellipse
  const add = async (idx, text) => { const l = page.locator('.prompt-list').nth(idx); await l.locator('.row input').fill(text); await l.getByRole('button', { name: 'Add' }).click(); };
  await add(0, 'a red lighthouse on rocks'); await add(0, 'sailboats in a harbour');
  await add(1, 'flat vector poster, warm sunset palette');
  return `${await page.locator('.prompt-list li').count()} prompts`;
});

await step('P13 expand prompts', async () => {
  await page.getByRole('button', { name: 'Expand prompts' }).click();
  await page.locator('.expanded p').waitFor({ timeout: 200_000 });
  return (await page.locator('.expanded p').textContent()).slice(0, 80) + '…';
});

await step('P2 generate in region', async () => {
  await mode('Generate in region');
  await page.locator('.action-bar .seg button', { hasText: 'icon' }).click();
  await dragOnBoard(40, 40, 260, 240);
  const before = await imageCount(); await action('Generate'); const err = await waitJob();
  if (err) throw new Error(err);
  return `images ${before} → ${await imageCount()}`;
});

await step('P3 layout to images', async () => {
  await mode('Layout → images');
  await dragOnBoard(300, 260, 700, 560); await dragOnBoard(720, 40, 1160, 300);
  await shot('03a-layout-boxes');
  const before = await imageCount(); await action('Generate'); const err = await waitJob();
  if (err) throw new Error(err);
  return `images ${before} → ${await imageCount()}`;
});

await step('P7 sketch to image', async () => {
  await mode('Sketch → image');
  await dragOnBoard(60, 600, 200, 600, 5); await dragOnBoard(200, 600, 130, 480, 5); await dragOnBoard(130, 480, 60, 600, 5);
  const before = await imageCount(); await action('Turn sketch into image'); const err = await waitJob();
  if (err) throw new Error(err);
  return `images ${before} → ${await imageCount()}`;
});

await step('P8 restyle region', async () => {
  await mode('Restyle region');
  await dragOnBoard(280, 240, 720, 580);
  const before = await imageCount(); await action('Restyle region'); const err = await waitJob();
  if (err) throw new Error(err);
  return `images ${before} → ${await imageCount()}`;
});

await step('P4 sketch edit', async () => {
  await mode('Sketch edit');
  await dragOnBoard(760, 60, 1000, 260);
  await dragOnBoard(800, 100, 950, 220, 10);
  await action('Apply sketch edit'); const err = await waitJob();
  if (err) throw new Error(err);
  return 'edited';
});

await step('P5 move object', async () => {
  await mode('Move object');
  await dragOnBoard(780, 80, 880, 180);
  await dragOnBoard(830, 130, 1030, 160); // drag target
  await action('Move object'); const err = await waitJob();
  if (err) throw new Error(err);
  return 'moved';
});

await step('P6 resize object', async () => {
  await mode('Resize object');
  await dragOnBoard(760, 60, 900, 200);
  await dragOnBoard(900, 200, 980, 270); // pull corner
  await action('Resize object'); const err = await waitJob();
  if (err) throw new Error(err);
  return 'resized';
});

await step('P9 collage', async () => {
  await mode('Collage');
  await dragOnBoard(780, 60, 1000, 280); await dragOnBoard(320, 280, 600, 520);
  await action('Arrange');
  await page.locator('.collage-svg').waitFor();
  await shot('09a-collage-editor');
  const before = await imageCount();
  await page.getByRole('button', { name: 'Blend into one image' }).click();
  await page.waitForFunction(() => !document.querySelector('.collage-svg'), null, { timeout: 400_000 }).catch(() => {});
  const err = await bannerError();
  if (err) throw new Error(err);
  return `images ${before} → ${await imageCount()}`;
});

await step('P10 refine loop', async () => {
  await mode('Compose');
  const [x, y] = await toScreen(150, 140); await page.mouse.click(x, y); // select the P2 icon
  await page.getByRole('button', { name: 'Refine by drawing…' }).click();
  const svg = page.locator('.refine-svg'); const b = await svg.boundingBox();
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.2); await page.mouse.down(); await page.mouse.move(b.x + b.width * 0.5, b.y + b.height * 0.3, { steps: 8 }); await page.mouse.up();
  await page.getByRole('button', { name: 'Note' }).click(); await page.mouse.click(b.x + b.width * 0.6, b.y + b.height * 0.6);
  await shot('10a-annotated');
  await page.getByRole('button', { name: 'Send marks to model' }).click();
  await page.getByRole('button', { name: 'Refine again' }).waitFor({ timeout: 400_000 });
  const versions = await page.locator('.versions .thumb').count();
  await shot('10b-refined');
  await page.locator('.modal header button.icon').click();
  return `${versions} versions`;
});

await step('P14 describe', async () => {
  await page.getByRole('button', { name: 'Describe' }).click();
  await page.locator('.caption').waitFor({ timeout: 200_000 });
  return (await page.locator('.caption').textContent()).slice(0, 80) + '…';
});

await step('P11 palette', async () => {
  await mode('Palette');
  const sw = page.locator('.palette-chart g');
  const n = await sw.count();
  for (let i = 0; i < Math.min(4, n); i++) await sw.nth(i).click();
  await shot('11a-palette');
  await page.getByRole('button', { name: 'Apply palette' }).click();
  return `${n} colours → kept 4; history top: ${await page.locator('.history li.active').textContent()}`;
});

await step('P12 structure', async () => {
  await mode('Structure');
  await dragOnBoard(20, 20, 1180, 780);
  await action('Show structure');
  return `${await page.locator('.structure circle').count()} graph nodes`;
});

await browser.close();
console.log(JSON.stringify(results, null, 2));
