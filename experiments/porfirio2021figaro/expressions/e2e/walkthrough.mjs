// Walks through all five processes in a headless browser against the production server.
// Usage: npm run build && NODE_ENV=production npx tsx server/index.ts & node e2e/walkthrough.mjs
import { chromium } from 'playwright';

const URL = process.env.URL ?? 'http://localhost:8787';
const shots = process.env.SHOTS ?? 'e2e/shots';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.stack));
await page.goto(URL);
await page.evaluate(() => localStorage.clear());
await page.reload();

const toScreen = (x, y) =>
  page.evaluate(([x, y]) => {
    const svg = document.querySelector('svg.tabletop');
    const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM());
    return { x: p.x, y: p.y };
  }, [x, y]);
const figCenter = async (fig) => {
  const b = await page.locator(`.figurine-${fig} circle`).boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
async function drag(fig, x, y) {
  const a = await figCenter(fig);
  const b = await toScreen(x, y);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 15 });
  await page.mouse.up();
}
async function say(fig, text) {
  await page.getByRole('button', { name: `🎙 Speak as ${fig}` }).click();
  await page.locator('.clips input').last().fill(text);
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: /Done speaking/ }).click();
  await page.waitForTimeout(100);
}
async function stick(key, ms = 300) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
  await page.waitForTimeout(350);
}

// Process 1
await page.screenshot({ path: `${shots}/1-layout.png` });
console.log('P1 projected layout image present:', await page.locator('svg.tabletop image').count());

// Process 2 — scene 1
await page.getByRole('button', { name: /Demonstrate/ }).click();
const typing = page.getByLabel(/type speech instead/);
if (await typing.count()) await typing.check();
async function scene(fn) {
  await page.getByRole('button', { name: /Start scene/ }).click();
  await fn();
  await page.getByRole('button', { name: /Stop scene/ }).click();
  await page.locator('.steps li:last-child.done').waitFor({ timeout: 120000 }).catch(async () => {
    console.log('compose not done; error:', await page.locator('.error').textContent().catch(() => '-'));
  });
}
await scene(async () => {
  await drag('human', 455, 270); // to reception
  await say('robot', 'Hello and welcome!');
  await stick('ArrowUp');
  await say('human', 'Where is the gallery?');
  await stick('ArrowRight');
  await drag('robot', 770, 120); // robot to gallery
});
await page.screenshot({ path: `${shots}/2-scene1.png` });
await scene(async () => {
  await drag('human', 455, 270);
  await say('robot', 'Hi, welcome in.');
  await stick('ArrowUp');
  await say('human', 'blibber blabber wonk');
  await say('robot', 'Goodbye, have a nice day!');
  await drag('human', 780, 430); // exit
});
console.log('P2 scenes recorded:', await page.locator('nav .count').first().textContent());

// Process 3
await page.getByRole('button', { name: /Review speech/ }).click();
const nUndef = await page.locator('.undef-list li').count();
console.log('P3 undefined utterances selected:', nUndef);
await page.screenshot({ path: `${shots}/3-review.png` });
for (let i = 0; i < nUndef; i++) await page.locator('.undef-list li').nth(0).getByRole('button', { name: 'negative', exact: true }).click().catch(() => {});
// assign each
const items = page.locator('.undef-list li');
for (let i = 0; i < (await items.count()); i++) await items.nth(i).getByRole('button', { name: 'negative', exact: true }).click();
if (nUndef) await page.getByRole('button', { name: /Apply/ }).click();
console.log('P3 remaining undefined:', await page.locator('.undef-list li').count());

// Process 4
await page.getByRole('button', { name: /4 · Program/ }).click();
await page.getByRole('button', { name: /Synthesize program/ }).click();
console.log('P4 traces:', await page.locator('.trace').count(), 'nodes:', await page.locator('.program-graph .node').count(), 'edges:', await page.locator('.program-graph .edge').count());
await page.screenshot({ path: `${shots}/4-program.png`, fullPage: true });

// Process 5
await page.getByRole('button', { name: /5 · Run/ }).click();
await page.getByRole('button', { name: /Compile program/ }).click();
await page.getByRole('button', { name: /▶ Run/ }).click();
for (let i = 0; i < 6; i++) {
  const btn = page.locator('.event-btn').first();
  try {
    await btn.waitFor({ timeout: 8000 });
  } catch {
    break;
  }
  console.log('P5 human event:', (await btn.textContent())?.trim());
  await btn.click();
  await page.locator('.event-btn').first().waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
}
await page.waitForTimeout(4000);
console.log('P5 log:\n  ' + (await page.locator('.log li').allTextContents()).join('\n  '));
console.log('P5 robot utterances:', await page.locator('.robot-utts li').count());
await page.screenshot({ path: `${shots}/5-run.png`, fullPage: true });
await browser.close();
