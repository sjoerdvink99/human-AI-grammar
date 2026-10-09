// End-to-end walkthrough of all seven processes in a headless browser.
// Usage: npm run build && npm start   (in another shell)  then  node scripts/walkthrough.mjs
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const URL = process.env.APP_URL ?? 'http://localhost:8787';
const OUT = 'walkthrough';
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
page.on('console', (m) => m.type() === 'error' && console.log('[console]', m.text()));
await page.goto(URL);

const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png` });
const idle = async (label) => {
  const t0 = Date.now();
  await page.waitForTimeout(300);
  await page.waitForSelector('.busy', { state: 'detached', timeout: 900_000 });
  const err = await page.locator('.error').textContent().catch(() => null);
  console.log(`${label}: ${((Date.now() - t0) / 1000).toFixed(0)}s ${err ? 'ERROR ' + err : 'ok'}`);
  if (err) {
    await page.locator('.error').click();
    return false;
  }
  return true;
};
const tab = (name) => page.getByRole('button', { name: new RegExp(name) }).first().click();
const box = async () => page.locator('.scene canvas').boundingBox();

// P1
await page.getByRole('button', { name: '+ Demo participant' }).click();
await idle('add demo 1');
await page.getByRole('button', { name: '+ Demo participant' }).click();
await idle('add demo 2');
await page.getByRole('button', { name: '+ Demo participant' }).click();
await idle('add demo 3');
await page.getByRole('button', { name: 'Capture & fill backgrounds' }).click();
await idle('P1 extract + model_2 modify');
await shot('p1');

// P2
await tab('Blend');
await page.getByRole('button', { name: 'table', exact: true }).click();
await page.getByRole('button', { name: /Generate blended space/ }).click();
await idle('P2 blend');
await shot('p2');

// P4
await tab('Restyle');
await page.getByPlaceholder(/night time/).fill('make it night time with warm fairy lights');
await page.getByRole('button', { name: 'Restyle', exact: true }).click();
await idle('P4 restyle');
await shot('p4');

// P5
await tab('Edit region');
let b = await box();
await page.mouse.move(b.x + b.width * 0.05, b.y + b.height * 0.08);
await page.mouse.down();
await page.mouse.move(b.x + b.width * 0.3, b.y + b.height * 0.4, { steps: 5 });
await page.mouse.up();
await page.getByPlaceholder(/large window/).fill('a large round window showing a starry sky');
await page.getByRole('button', { name: 'Apply edit' }).click();
await idle('P5 edit region');
await shot('p5');

// P6
await tab('Arrange');
b = await box();
await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.7);
await page.mouse.down();
await page.mouse.move(b.x + b.width * 0.45, b.y + b.height * 0.6, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(300);
await shot('p6');

// P7
await tab('History');
await page.locator('.card').first().click();
await idle('P7 recall');
await shot('p7');

// P3
await tab('Upload');
await page.locator('input[type=file][accept="image/*"]').setInputFiles(`${OUT}/p2.png`);
await page.waitForSelector('img.wide');
await page.getByPlaceholder(/winter/).fill('snowy winter version');
await page.getByRole('button', { name: 'Transform & use' }).click();
await idle('P3 upload');
await shot('p3');

console.log('trace:\n' + (await page.locator('.trace ol').innerText()));
await browser.close();
