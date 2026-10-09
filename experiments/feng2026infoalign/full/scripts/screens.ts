// Walks through the five views with the smoke-test project and saves screenshots to scripts/screens/.
import { chromium } from 'playwright';
import { readFileSync, mkdirSync } from 'node:fs';
const project = JSON.parse(readFileSync('scripts/smoke-output.json', 'utf8'));
mkdirSync('scripts/screens', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
page.on('dialog', (d) => d.accept());
await page.goto('http://localhost:5173');
await page.evaluate((p) => localStorage.setItem('system-x-project-v1', JSON.stringify(p)), project);
await page.reload();
const tab = (name: string) => page.getByRole('button', { name: new RegExp(name) }).first().click();
await tab('Input'); await page.waitForTimeout(300);
await page.screenshot({ path: 'scripts/screens/1-input.png' });
await tab('Story'); await page.waitForTimeout(500);
await page.screenshot({ path: 'scripts/screens/2-story.png', fullPage: true });
await tab('Stylization'); await page.waitForTimeout(800);
await page.screenshot({ path: 'scripts/screens/3-style.png', fullPage: true });
await tab('Layout'); await page.waitForTimeout(1500);
await page.screenshot({ path: 'scripts/screens/4-layout.png', fullPage: true });
await page.getByRole('button', { name: /Use this layout/ }).first().click();
await page.waitForTimeout(1200);
// modify: drag the first text element, add an annotation
const hit = page.locator('svg.canvas rect.hit').nth(3);
const box = await hit.boundingBox();
if (box) { await page.mouse.move(box.x + 10, box.y + 10); await page.mouse.down(); await page.mouse.move(box.x + 60, box.y + 40, { steps: 5 }); await page.mouse.up(); }
await page.getByRole('button', { name: '+ Annotation' }).click();
await page.locator('.props textarea').fill('Under budget by $1.5M!');
await page.waitForTimeout(400);
await page.screenshot({ path: 'scripts/screens/5-canvas.png' });
const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export SVG/ }).click()]);
await dl.saveAs('scripts/screens/infographic.svg');
await browser.close();
console.log('ok');
