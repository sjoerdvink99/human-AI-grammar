// End-to-end walkthrough of all four processes against a running server, using the real model CLI.
// Usage: BASE=http://localhost:3087 CHROMIUM_PATH=... node e2e/walkthrough.mjs
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3001';
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const shots = here('./shots/');
mkdirSync(shots, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on('pageerror', (e) => log('PAGE ERROR', e.message));
page.on('dialog', (d) => d.accept());

let id = process.env.PROJECT;
if (!id) {
  // Start state of processes 1 + 2: video_1 + transcript_1
  await page.goto(BASE);
  await page.fill('input[placeholder^="e.g."]', 'Peanut butter sandwich');
  await page.setInputFiles('input[accept="video/*"]', here('./sandwich.webm'));
  await page.setInputFiles('input[accept^=".srt"]', here('./sandwich.srt'));
  await page.click('button.primary');
  await page.waitForURL(/#\/p\//, { timeout: 120000 });
  id = page.url().split('#/p/')[1];
  log('created project', id);
} else {
  await page.goto(`${BASE}/#/p/${id}`);
}
await page.screenshot({ path: shots + '1-running.png' });

// Wait for processes 1–3
const t0 = Date.now();
for (;;) {
  const p = await (await fetch(`${BASE}/api/projects/${id}`)).json();
  const st = Object.entries(p.processes).map(([k, v]) => `${k}:${v.status}`).join(' ');
  if (p.processes.p3.status === 'done' && !p.running) break;
  if (Object.values(p.processes).some((v) => v.status === 'error') && !p.running) throw new Error('pipeline failed: ' + JSON.stringify(p.processes));
  if (Date.now() - t0 > 15 * 60_000) throw new Error('timeout');
  log(st);
  await new Promise((r) => setTimeout(r, 10000));
}
log('pipeline done in', Math.round((Date.now() - t0) / 1000), 's');
await page.reload();
await page.waitForSelector('.step-card');
await page.screenshot({ path: shots + '2-editor.png', fullPage: true });

let p = await (await fetch(`${BASE}/api/projects/${id}`)).json();
log('steps_1', p.steps_1.map((s) => `${s.title} [${s.start}-${s.end}]`));
log('thumbnail_candidates_1', JSON.stringify(p.thumbnail_candidates_1));
log('objects_1', p.objects_1.map((o) => o.name));
log('object_regions_1', JSON.stringify(p.object_regions_1));
log('step_objects_1', JSON.stringify(p.step_objects_1));
log('dependencies_1', JSON.stringify(p.dependencies_1));

// [human modify] steps -> steps_2
const title = page.locator('.step-title').first();
await title.fill('Gather everything you need');
// [human select] thumbnails -> thumbnails_1 (pick the last candidate of step 2)
await page.locator('.step-card').nth(1).locator('.strip img').last().click();
// [human modify] objects + step_objects -> objects_2 + step_objects_2
await page.locator('.obj-row').first().click();
await page.locator('.obj-detail input').first().fill(p.objects_1[0].name + ' (edited)');
await page.locator('.obj-detail .toggle').first().click();
// [human select] object image -> object_images_1
await page.locator('.obj-detail .strip button').click(); // show all frames
await page.locator('.obj-detail .strip img').nth(3).click();
// [human modify] region -> object_regions_2
const box = await page.locator('.region-editor').boundingBox();
await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.3);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.8, { steps: 5 });
await page.mouse.up();
await page.waitForTimeout(1200);
// [tool_2 compose] -> dependencies_2
await page.click('text=Recompose from objects');
await page.waitForTimeout(800);
p = await (await fetch(`${BASE}/api/projects/${id}`)).json();
log('dependencies_2', JSON.stringify(p.dependencies_2));
// [human modify] -> dependencies_3: connect the first and last steps
// pick a forward pair of steps that is not linked yet
const order = p.dependencies_2.nodes;
let pair = null;
for (let i = 0; i < order.length && !pair; i++)
  for (let j = i + 1; j < order.length && !pair; j++)
    if (!p.dependencies_2.edges.some((e) => e.from === order[i] && e.to === order[j])) pair = [i, j];
const nodes = page.locator('.dep-graph .node');
await nodes.nth(pair[0]).click();
await nodes.nth(pair[1]).click();
await page.waitForTimeout(1200);
await page.screenshot({ path: shots + '3-edited.png', fullPage: true });

p = await (await fetch(`${BASE}/api/projects/${id}`)).json();
const check = {
  steps_2: !!p.steps_2 && p.steps_2.some((s) => s.title === 'Gather everything you need'),
  thumbnails_1: Object.keys(p.thumbnails_1).length > 0,
  objects_2: !!p.objects_2 && p.objects_2[0].name.endsWith('(edited)'),
  step_objects_2: !!p.step_objects_2,
  object_images_1: Object.keys(p.object_images_1).length > 0,
  object_regions_2: !!p.object_regions_2,
  dependencies_2: !!p.dependencies_2,
  dependencies_3: !!p.dependencies_3 && p.dependencies_3.edges.some((e) => e.manual),
};
log('process 4 state written:', JSON.stringify(check));

// [tool_3 translate] -> tutorial_1
await page.click('text=Preview tutorial');
await page.waitForTimeout(1500);
await page.screenshot({ path: shots + '4-preview.png' });
const tut = await browser.newPage({ viewport: { width: 1000, height: 800 } });
await tut.goto(`${BASE}/api/projects/${id}/tutorial`);
await tut.screenshot({ path: shots + '5-tutorial.png', fullPage: true });
log('tutorial bytes', (await tut.content()).length);
await browser.close();
if (!Object.values(check).every(Boolean)) process.exit(1);
log('OK');
