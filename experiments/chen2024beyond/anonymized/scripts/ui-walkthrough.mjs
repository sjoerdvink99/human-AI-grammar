// Drives the running app (http://localhost:8787, production build) through all three processes.
import { chromium } from "playwright";
const page = await (await chromium.launch()).newPage({ viewport: { width: 1500, height: 1000 } });
const shot = (n) => page.screenshot({ path: `docs/p${n}.png`, fullPage: true });
await page.goto(process.env.APP_URL || "http://localhost:8787");
await page.fill('input[type=number]', "4");
await page.click("button.primary:has-text(\"Generate insights\")");
await page.waitForSelector("text=Rank & choose →", { timeout: 300000 });
console.log("P1 done");
await shot(1);
await page.click("button.primary:has-text(\"Rank & choose\")");
await page.fill('input[placeholder="e.g. weekend"]', "rain");
await page.locator(".cards .card").first().locator("button").click();
await page.locator(".p2 textarea").fill((await page.locator(".p2 textarea").inputValue()) + " (Café sales, summer 2026.)");
await shot(2);
await page.click("text=Make data comic →");
await page.click("text=Generate story & storyboard");
await page.waitForSelector(".story", { timeout: 300000 });
console.log("P3 story done");
// human modify r13: edit style
await page.locator('.p3 label.field:has-text("Style") input').fill("Flat cartoon, bold outlines, café setting");
// human select: keep first two panels only + highlight a story span
const boxes = page.locator(".sb-panel input[type=checkbox]");
const n = await boxes.count();
for (let i = 2; i < n; i++) await boxes.nth(i).uncheck();
await page.locator(".story p").first().selectText();
await page.click("text=+ Add highlighted passage as a panel");
console.log("selections", await page.locator(".selections li").count());
await page.click("button:has-text('Illustrate')");
await page.waitForSelector("text=r17 · Composed comic", { timeout: 400000 });
console.log("P3 illustrations done; images:", await page.locator(".tile img").count());
await page.selectOption('.compose-controls select', "row");
await page.locator(".comp-items li").nth(1).locator("button:has-text('↑')").click();
await shot(3);
console.log("composed present:", await page.locator("img.composed").count());
process.exit(0);
