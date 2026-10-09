// End-to-end walkthrough of all four processes against a running server (npm start).
// Usage: node scripts/e2e.mjs [baseUrl] [chromiumPath]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:8787';
const executablePath = process.argv[3] || undefined;
mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
page.on('pageerror', (e) => console.error('PAGE ERROR', e));
const log = (...a) => console.log('✓', ...a);

await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();

// Process 1
await page.getByText(/planes extracted/).waitFor();
log('P1 tool_1 extract:', await page.getByText(/planes extracted/).textContent());
await page.locator('.label-chip').waitFor({ timeout: 120000 });
log('P1 model_1 assign:', await page.locator('.assign').textContent());
const recs = page.locator('.panel:has(h3:text("Recommended")) .proxy-card');
log('P1 tool_2 match:', await recs.count(), 'recommendations');
await recs.first().click();
log('P1 human_1 select');
const svg = page.locator('.scene-view');
const box = await svg.boundingBox();
await page.screenshot({ path: 'screenshots/p1-assisted.png' });
await page.locator('.placement-controls input[type=range]').first().fill('0.15');
log('P1 human_1 specify (size)');
await page.getByRole('button', { name: 'Place proxy' }).click();
await page.getByText('Virtual scene: 1 proxy').waitFor();
log('P1 tool_3 modify → scene has 1 proxy; loop continues with next plane');
await page.locator('.label-chip').waitFor({ timeout: 120000 });
log('P1 loop round 2 assign:', await page.locator('.assign').textContent());

// Process 2
await page.getByRole('button', { name: 'Author · manual' }).click();
await page.locator('.proxy-card').filter({ hasText: 'Treasure chest' }).click();
log('P2 human_1 select');
// drag onto the table region of the sample room (approx 0.52, 0.62)
await page.mouse.move(box.x + box.width * 0.52, box.y + box.height * 0.62);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.63);
await page.mouse.up();
log('P2 human_1 specify (drag)');
await page.getByRole('button', { name: 'Place proxy' }).click();
await page.getByText('Virtual scene: 2 proxies').waitFor();
await page.screenshot({ path: 'screenshots/p2-manual.png' });
log('P2 tool_3 modify → 2 proxies');

// Process 3
await page.getByRole('button', { name: 'Play' }).click();
await page.getByRole('button', { name: 'Start game' }).click();
log('P3 tool_4 translate:', await page.locator('.events li').first().textContent());
const scene = await page.evaluate(() => JSON.parse(localStorage.getItem('systemx.virtual_scene')));
const chest = scene.placements[1];
const b3 = await page.locator('.scene-view').boundingBox();
await page.mouse.click(b3.x + b3.width * chest.x, b3.y + b3.height * chest.y);
log('P3 human_2 interact at', chest.x.toFixed(2), chest.y.toFixed(2));
await page.locator('.track-box').first().waitFor({ timeout: 120000 });
log('P3 model_2 extract + tool_1 translate:', await page.locator('.track-box').count(), 'tracked objects');
log('P3 tool_4 execute:', await page.locator('.events li').first().textContent(), '| score', await page.locator('.big').first().textContent());
await page.screenshot({ path: 'screenshots/p3-play.png' });

// Process 4
await page.getByRole('button', { name: 'Library builder' }).click();
await page.locator('.asset').filter({ hasText: 'Rocket' }).click();
await page.locator('.asset').filter({ hasText: 'Alien' }).click();
await page.locator('.asset').filter({ hasText: 'Star' }).click();
log('P4 human_1 select: 3 assets');
const selects = page.locator('.cat-list select');
await selects.nth(0).selectOption('door');
await selects.nth(1).selectOption('chair');
await selects.nth(2).selectOption('table');
log('P4 human_1 assign');
await page.locator('input.text').fill('Space adventure');
log('P4 human_1 specify theme');
await page.getByRole('button', { name: 'Compose library' }).click();
await page.getByRole('button', { name: 'Use as proxy library' }).click();
log('P4 tool_4 compose → library active');
await page.screenshot({ path: 'screenshots/p4-library.png' });

await browser.close();
console.log('Walkthrough complete.');
