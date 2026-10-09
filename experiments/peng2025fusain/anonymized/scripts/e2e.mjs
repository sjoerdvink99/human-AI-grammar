// Walks through every process once in a headless browser. Needs `npm run dev` running.
import { chromium } from "playwright-core";
const base = process.env.URL || "http://localhost:5173";
const out = process.env.OUT || ".tmp";
const b = await chromium.launch();
const page = await b.newPage({ viewport: { width: 1440, height: 1000 } });
page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();
const layers = () => page.locator(".layers li").count();
const drag = async (loc, a, z) => {
  const bb = await loc.boundingBox();
  await page.mouse.move(bb.x + bb.width * a[0], bb.y + bb.height * a[1]);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(bb.x + bb.width * (a[0] + ((z[0] - a[0]) * i) / 8), bb.y + bb.height * (a[1] + ((z[1] - a[1]) * i) / 8));
  await page.mouse.up();
};

// P1
await page.fill('input[aria-label="Search query"]', "lighthouse");
await page.click('button[type=submit]');
await page.locator(".thumb").first().waitFor();
console.log("P1 results:", await page.locator(".thumb").count());
await page.locator(".thumb").first().click();
const stage = page.locator(".ref-stage img");
await stage.waitFor();
await page.waitForFunction(() => document.querySelector(".ref-stage img")?.naturalWidth > 0);
// P2
await drag(stage, [0.2, 0.2], [0.7, 0.8]);
await page.getByText("Place on canvas").click();
console.log("P2 layers:", await layers());
// P3
await page.getByText("Segment objects").click();
await drag(stage, [0.1, 0.1], [0.9, 0.9]);
await page.locator(".segment").first().waitFor();
console.log("P3 segments:", await page.locator(".segment").count());
await page.locator(".segment").nth(1).click();
await page.getByText("Add selected segment to canvas").click();
console.log("P3 layers:", await layers());
// P4
await page.getByText("Sample texture").click();
await drag(stage, [0.4, 0.4], [0.55, 0.55]);
await page.getByText("Paint with this texture").click();
const cv = page.locator(".canvas-wrap canvas");
await drag(cv, [0.05, 0.9], [0.95, 0.85]);
console.log("P4 layers:", await layers());
// P5 brush + move
await page.locator(".toolbar button", { hasText: "Brush" }).click();
await drag(cv, [0.1, 0.1], [0.3, 0.2]);
await page.locator(".toolbar button", { hasText: "Move" }).click();
await drag(cv, [0.5, 0.5], [0.4, 0.45]);
console.log("P5 layers:", await layers());
// P6
await page.fill("textarea", "a lighthouse on a rocky coast, warm evening light, flat illustration");
await page.screenshot({ path: `${out}/e2e-canvas.png` });
// P7, P9, P8
await page.getByText("Render canvas").click();
await page.getByText("Render with prompt").click();
await page.getByText("Select region…").click();
await drag(cv, [0.3, 0.3], [0.7, 0.7]);
await page.getByText("Re-render region").click();
await page.waitForFunction(() => document.querySelectorAll(".rendering.pending").length === 0 && document.querySelectorAll(".rendering").length === 3, null, { timeout: 400000 });
console.log("renderings done:", await page.locator(".rendering.done").count(), "errors:", await page.locator(".rendering.error").count());
for (const e of await page.locator(".err-tile").allTextContents()) console.log("  error:", e);
// P10
await page.locator(".rendering.done").first().click();
const before = await layers();
await page.getByText("Bring to canvas").click();
await page.waitForFunction((n) => document.querySelectorAll(".layers li").length > n, before);
await page.locator(".toolbar button", { hasText: "Eraser" }).click();
await drag(cv, [0.2, 0.2], [0.4, 0.4]);
console.log("P10 layers:", await layers());
await page.screenshot({ path: `${out}/e2e-final.png` });
await b.close();
