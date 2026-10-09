// tool_2 execute: render an HTML document in headless Chromium.
// Produces the visual artifact (PNG screenshot) and the render report record (r20).
import { chromium } from 'playwright';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './model.js';

let browserPromise;
const browser = () => (browserPromise ??= chromium.launch());

export async function closeBrowser() {
  if (browserPromise) await (await browserPromise).close();
  browserPromise = undefined;
}

export const VIEWPORT = { width: 1280, height: 800 };
const MAX_HEIGHT = 4000;

export async function renderHtml(code) {
  const b = await browser();
  const page = await b.newPage({ viewport: VIEWPORT });
  const consoleErrors = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(String(e.message || e)));
  // Generated pages must be self-contained: block network except data: URIs.
  const blocked = [];
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith('data:') || url === 'about:blank') return route.continue();
    blocked.push(url);
    return route.abort();
  });
  const t0 = Date.now();
  try {
    await page.setContent(code, { waitUntil: 'load', timeout: 15000 });
    await page.waitForTimeout(150);
    const metrics = await page.evaluate(() => ({
      title: document.title,
      pageWidth: document.documentElement.scrollWidth,
      pageHeight: document.documentElement.scrollHeight,
      elementCount: document.querySelectorAll('*').length,
      imagesMissingAlt: [...document.images].filter((i) => !i.alt).length,
      horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth,
    }));
    const height = Math.min(metrics.pageHeight, MAX_HEIGHT);
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: VIEWPORT.width, height: Math.max(height, 1) } });
    const name = 'render-' + crypto.createHash('sha1').update(code).digest('hex').slice(0, 12) + '.png';
    await fs.writeFile(path.join(DATA_DIR, name), png);
    return {
      image: '/data/' + name,
      imageWidth: VIEWPORT.width,
      imageHeight: Math.max(height, 1),
      report: {
        ok: consoleErrors.length === 0,
        renderMs: Date.now() - t0,
        ...metrics,
        truncatedScreenshot: metrics.pageHeight > MAX_HEIGHT,
        consoleErrors,
        blockedRequests: blocked.slice(0, 10),
      },
    };
  } finally {
    await page.close();
  }
}
