// Walks through every process once in a headless browser. Usage: node e2e/walkthrough.mjs [url] [screenshot-dir]
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://localhost:5173';
const shots = process.argv[3] ?? '/tmp/sx-shots';
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const log = (s) => console.log('✓', s);
const fs = await import('node:fs');
fs.mkdirSync(shots, { recursive: true });

await page.goto(url);
await page.evaluate(() => localStorage.clear());
await page.reload();

// P1
await page.getByRole('button', { name: 'Generate dataset' }).click();
await page.locator('main svg circle').first().waitFor();
log(`P1 generate → r3/r4: ${await page.locator('main section').nth(1).locator('svg').first().locator('circle').count()} points`);
await page.screenshot({ path: `${shots}/p1.png`, fullPage: true });

// P2: modify the correlation slider and apply
const slider = page.locator('input[type=range]').first();
await slider.fill('-0.8');
await page.getByRole('button', { name: 'Apply changes' }).click();
await page.getByText('Round 2').first().waitFor();
log('P2 modify constraints → regenerate (round 2)');
await page.screenshot({ path: `${shots}/p2.png`, fullPage: true });

// P3
await page.getByRole('button', { name: /Explore variants/ }).click();
await page.getByRole('button', { name: 'Generate variants' }).click();
const nVariants = await page.locator('.variant').count();
log(`P3 generate variants → ${nVariants}`);
await page.screenshot({ path: `${shots}/p3.png`, fullPage: true });
await page.getByRole('button', { name: 'Use this variant' }).nth(1).click();
await page.getByText('Working dataset plot').waitFor();
log('P3 select variant → r7/r8');

// P4: brush on the plot
const svg = page.locator('main section').first().locator('svg').first();
const box = await svg.boundingBox();
await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.15);
await page.mouse.down();
await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.4, { steps: 8 });
await page.mouse.up();
await page.locator('.candidate').first().waitFor();
log(`P4 select region → ${await page.locator('.candidate').count()} pattern candidates`);
await page.screenshot({ path: `${shots}/p4a.png`, fullPage: true });
await page.locator('.candidate').first().click();
await page.getByText(/cluster in income/).waitFor();
log('P4 select pattern → region constraint (r2_3) and modified r7_2');

// P5: edit a cell
const cell = page.locator('table.data tbody tr').nth(2).locator('input').first();
await cell.fill('79');
await cell.press('Enter');
await page.getByText(/row 3: age = 79/).waitFor();
log('P5 edit cell → pin constraint (r2_4) and r7_4');
// P5: drag a point
await page.getByRole('button', { name: 'Drag points' }).click();
const pt = svg.locator('circle').nth(10);
const pb = await pt.boundingBox();
await page.mouse.move(pb.x + pb.width / 2, pb.y + pb.height / 2);
await page.mouse.down();
await page.mouse.move(pb.x + 60, pb.y + 40, { steps: 6 });
await page.mouse.up();
await page.getByText(/row 11: income =/).waitFor();
log('P5 drag point → pins');
await page.screenshot({ path: `${shots}/p5.png`, fullPage: true });

// P6
await page.getByRole('button', { name: /Evaluate & export/ }).click();
await page.getByRole('button', { name: /Use the dataset from/ }).click();
await page.getByRole('button', { name: 'Evaluate working dataset' }).click();
await page.getByText('overall fidelity').waitFor();
log(`P6 evaluate → overall ${await page.locator('.kpi-v').first().textContent()}, ${await page.locator('.chart-card').count()} chart cards`);
await page.getByRole('button', { name: 'Prepare export' }).click();
await page.getByText('Exported dataset').waitFor();
const dl = page.waitForEvent('download');
await page.getByRole('button', { name: /Download CSV/ }).click();
log(`P6 export → ${(await dl).suggestedFilename()}`);
await page.screenshot({ path: `${shots}/p6.png`, fullPage: true });

await browser.close();
if (errors.length) {
  console.error('Browser errors:\n' + errors.join('\n'));
  process.exit(1);
}
console.log('All processes reachable.');
