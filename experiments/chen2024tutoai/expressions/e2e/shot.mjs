// Screenshot helper: node e2e/shot.mjs <url> <out.png> [selector]
import { chromium } from 'playwright';
const [url, out, sel] = process.argv.slice(2);
const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
await p.goto(url); await p.waitForTimeout(1500);
if (sel) await p.locator(sel).first().screenshot({ path: out }); else await p.screenshot({ path: out, fullPage: true });
await b.close();
