// End-to-end walkthrough of all six processes against the running dev server (npm run dev).
// Usage: npx tsx scripts/walkthrough.ts [baseUrl]   — screenshots go to walkthrough/
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5173';
mkdirSync('walkthrough', { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const shot = (n: string) => page.screenshot({ path: `walkthrough/${n}.png`, fullPage: false });
const log = (...a: unknown[]) => console.log(new Date().toISOString().slice(11, 19), ...a);

await page.goto(base);

// ---- Process 6 first so model_1 has trained weights
log('P6 train');
await page.getByRole('button', { name: 'Train model' }).click();
await page.getByRole('button', { name: 'Extract answers & train' }).click();
await page.getByText(/Trained weights v\d+/).waitFor();
await shot('p6-train');

// ---- Process 1
log('P1 generate');
await page.getByRole('button', { name: 'Explore' }).click();
await page.locator('.columns li').first().waitFor();
await page.fill('#utterance', 'how does fuel efficiency differ between regions?');
await page.getByRole('button', { name: 'Generate charts' }).click();
await page.locator('.chart-card').first().waitFor({ timeout: 300_000 });
await page.waitForTimeout(800);
log('P1 charts:', await page.locator('.chart-card').count());
await shot('p1-charts');

// ---- Process 2: select a chart
log('P2 select');
await page.locator('.chart-card').first().click();
await page.locator('.detail .vega-chart svg').first().waitFor();
await shot('p2-selected');

// ---- Process 3: select step 5 (chart type), change it, regenerate the rest
log('P3 edit step');
await page.locator('.step').nth(4).click();
await page.locator('.step.selected .segmented button', { hasText: 'Line' }).click();
await page.getByRole('button', { name: 'Apply & regenerate later steps' }).click();
await page.locator('.versions .chip', { hasText: 'v2' }).waitFor({ timeout: 300_000 });
await page.waitForTimeout(800);
await shot('p3-regenerated');

// ---- Process 4: configuration
log('P4 configure');
await page.locator('.config .segmented button', { hasText: 'Bar' }).click();
await page.locator('.config input').first().fill('Fuel efficiency by region');
await page.locator('.versions .chip', { hasText: 'v3' }).waitFor();
await page.waitForTimeout(500);
await shot('p4-configured');

// ---- Process 1 loop: modify the utterance and run again
log('P1 loop');
await page.fill('#utterance', 'how does fuel efficiency differ between regions, only cars after 1976?');
await page.getByRole('button', { name: 'Run again' }).click();
await page.locator('.rounds .chip').nth(1).waitFor();
await page.waitForFunction(() => !document.querySelector('.rounds .chip:nth-child(2)')?.textContent?.includes('⏳'), null, { timeout: 300_000 });
await page.waitForTimeout(800);
await shot('p1-round2');

// ---- Process 5: curation
log('P5 curate');
await page.getByRole('button', { name: 'Curate dataset' }).click();
const boxes = page.locator('.triplets input[type=checkbox]');
await boxes.nth(1).check();
await boxes.nth(13).check();
await page.getByRole('button', { name: /Use 2 selected/ }).click();
await page.getByRole('button', { name: 'Generate', exact: true }).click();
await page.locator('.abstracts li div:not(.small)').first().waitFor({ timeout: 300_000 });
await page.fill('textarea[placeholder^="What is wrong"]', 'Some versions still mention exact column names; make them sound more like spoken questions.');
await page.getByRole('button', { name: 'Revise the prompt with this feedback' }).click();
await page.getByRole('button', { name: 'Generate additional utterances' }).click();
await page.locator('.judge li').first().waitFor({ timeout: 300_000 });
await page.getByRole('button', { name: 'Mark all consistent' }).click();
await page.locator('.judge li .segmented button', { hasText: 'inconsistent' }).first().click();
await page.getByRole('button', { name: /Keep consistent ones/ }).click();
await page.getByText(/Saved dataset with/).waitFor();
await shot('p5-curated');

// ---- Process 6 again on the curated dataset
log('P6 retrain on curated');
await page.getByRole('button', { name: 'Train the model →' }).click();
await page.getByRole('button', { name: 'Extract answers & train' }).click();
await page.getByText(/Trained weights v\d+/).waitFor();
await shot('p6-retrained');
log('done');
await browser.close();
