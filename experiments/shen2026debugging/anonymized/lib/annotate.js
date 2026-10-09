// Draw the spatial instruction (r12) onto the screenshot (r11) so the model sees both together.
// Pure conversion of inputs for the model call; not a separate design step.
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { DATA_DIR } from './model.js';

export async function annotateRegions(imagePath, regions, { width, height }) {
  const b64 = (await fs.readFile(imagePath)).toString('base64');
  const boxes = regions
    .map((r, i) => `<div style="position:absolute;left:${r.x}px;top:${r.y}px;width:${r.w}px;height:${r.h}px;border:4px solid #e11;box-sizing:border-box"><span style="background:#e11;color:#fff;font:bold 18px sans-serif;padding:2px 6px">${i + 1}</span></div>`)
    .join('');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<body style="margin:0;position:relative"><img src="data:image/png;base64,${b64}" style="display:block">${boxes}</body>`);
    const out = path.join(DATA_DIR, path.basename(imagePath, '.png') + `-annot-${Date.now()}.png`);
    await page.screenshot({ path: out, clip: { x: 0, y: 0, width, height } });
    return out;
  } finally {
    await browser.close();
  }
}
