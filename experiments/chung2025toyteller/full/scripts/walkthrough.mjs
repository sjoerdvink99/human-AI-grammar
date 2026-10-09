// End-to-end walkthrough of all 11 processes against the running app (vite on :5173, server on :8787).
// Usage: node scripts/walkthrough.mjs [outDir]
import { chromium } from 'playwright';

const out = process.argv[2] ?? '/tmp/sx-shots';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const T = { timeout: 180_000 };

async function drag(tokenIndex, dx, dy, ms = 1800) {
  const box = await page.locator('g.token').nth(tokenIndex).boundingBox();
  const x = box.x + box.width / 2, y = box.y + box.height / 2 - 8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const steps = Math.round(ms / 50);
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps);
    await page.waitForTimeout(50);
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
}
const story = () => page.evaluate(() => JSON.parse(localStorage.getItem('sx.story') ?? '{"segments":[]}'));

await page.goto('http://localhost:5173');
await page.evaluate(() => localStorage.clear());
await page.reload();

// Process 1
await page.getByPlaceholder('Where and when').fill('A moonlit meadow at the edge of an old forest');
await page.getByText('Fill in with AI').click();
await page.getByText('Use this').click(T);
log('P1 setting expanded:', await page.locator('input').first().inputValue());
// Process 2
await page.getByText('Generate portraits').click();
await page.locator('.portrait img').first().waitFor(T);
log('P2 portraits:', await page.locator('.portrait img').count());
await page.screenshot({ path: `${out}/1-setting.png` });
await page.getByText('Go to playground').click();

// Process 3 + 4
await drag(0, 260, -40);
await page.getByText('Complete with AI').click();
await page.locator('.segment textarea.sentence').first().waitFor(T);
let s = await story();
log('P3 segment frames:', s.segments[0].motion.A.length, 'P4 sentence:', s.segments[0].sentence);

// Process 5 + 6
await page.getByPlaceholder('Direction').fill('the other character gets scared and runs away');
await page.getByRole('button', { name: '✍ Write' }).click();
await page.getByText('Add to timeline').waitFor(T);
await page.screenshot({ path: `${out}/2-text-first-preview.png` });
await page.getByText('Add to timeline').click();
s = await story();
log('P5/P6 sentence:', s.segments[1].sentence, 'frames', s.segments[1].motion.A.length);

// Process 7
const [nameA, nameB] = await page.locator('.token-name').allTextContents();
await page.getByPlaceholder('type the next sentence').fill(`${nameB} slowly walks back toward ${nameA}.`);
await page.getByText('Animate this sentence').click();
await page.getByText('Act it out myself').click(T);
await drag(1, -200, 30);
await page.getByText('Complete text-guided motion').click();
await page.getByText('Add to timeline').waitFor(T);
await page.getByText('Add to timeline').click();
s = await story();
log('P7 sentence:', s.segments[2].sentence, 'frames', s.segments[2].motion.A.length);

// Process 8
const first = page.locator('.segment textarea.sentence').first();
await first.fill('Edited: the fox bounded across the meadow.');
await page.locator('h3').first().click();
s = await story();
log('P8 edited:', s.segments[0].sentence, 'history', s.segments[0].sentenceHistory.length);

// Process 10
await page.locator('.segment').nth(1).getByText('Delete sentence').click();
await page.locator('.segment').nth(1).getByText('Regenerate sentence').click();
await page.locator('.segment').nth(1).locator('.seg-busy').waitFor({ state: 'detached', ...T });
s = await story();
log('P10 regenerated:', s.segments[1].sentence, 'history', s.segments[1].sentenceHistory);

// Process 9
const before = JSON.stringify(s.segments[0].motion.A);
await page.locator('.segment-head').first().click();
await page.waitForTimeout(400);
await drag(0, 0, 120, 1000);
s = await story();
log('P9 motion revised:', before !== JSON.stringify(s.segments[0].motion.A), 'sentence kept:', s.segments[0].sentence);

// Process 11
await page.getByText('Back to recording').click();
await page.getByText('Play story').click();
await page.waitForTimeout(1500);
log('P11 caption:', await page.locator('.caption').textContent());
await page.screenshot({ path: `${out}/3-playback.png` });
await browser.close();
