// End-to-end walkthrough in headless Chromium: P1 scan → P2 localize → screenshots.
// Usage: node e2e/walkthrough.mjs [step]   (step: scan | localize | shot)
import { chromium } from 'playwright-core';
import os from 'node:os';
const exe = process.env.CHROME ?? `${os.homedir()}/Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
const step = process.argv[2] ?? 'scan';
const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1500, height: 900 } });
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
await page.goto('http://localhost:5173');
await page.waitForSelector('nav');
if (step === 'scan') {
  await page.click('text=Capture demo scan');
  await page.waitForSelector('.thumbs img');
  await page.click('text=Reconstruct scene graph');
  await page.waitForFunction(() => document.querySelector('.steps li.error') || [...document.querySelectorAll('.steps li')].some((l) => l.textContent.includes('tool_6')) && !document.querySelector('.steps li.running'), null, { timeout: 900000, polling: 2000 });
  console.log(await page.locator('.steps').innerText());
}
if (step === 'localize') {
  await page.click('text=Take photo in demo room');
  await page.waitForSelector('img.query');
  await page.click('button:has-text("Localize")');
  await page.waitForSelector('button:has-text("Matching")');
  await page.waitForSelector('button:has-text("Localize")', { timeout: 120000 });
  await page.waitForTimeout(800);
  console.log(await page.locator('.kv').innerText());
}
if (step === 'voice') {
  await page.click('nav button:has-text("Voice command")');
  if (await page.locator('text=type instead').count()) await page.click('text=type instead');
  await page.fill('.transcript-input', 'add a blue ottoman in front of the sofa');
  await page.check('.toggle input >> nth=1');
  await page.click('button:has-text("Run")');
  await page.waitForSelector('text=Use this one', { timeout: 600000 });
  await page.screenshot({ path: 'e2e/shots/voice-assets.png' });
  await page.click('text=Use this one >> nth=0');
  await page.waitForSelector('text=Place here', { timeout: 600000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'e2e/shots/voice-placements.png' });
  await page.click('text=Place here >> nth=0');
  await page.waitForSelector('.ok', { timeout: 60000 });
}
if (step === 'direct') {
  await page.click('nav button:has-text("By hand")');
  await page.click('text=Find objects in view');
  await page.waitForSelector('.chip');
  await page.click('.chip >> nth=0');
  await page.mouse.click(900, 600);
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'e2e/shots/direct.png' });
  await page.click('text=Apply move');
}
await page.waitForTimeout(1500);
await page.screenshot({ path: `e2e/shots/${step}.png` });
await browser.close();
