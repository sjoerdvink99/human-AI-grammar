// Drives the running app (vite on :5173 + server on :8787) through processes 1–5, 8–12 and 3.
import { chromium } from "playwright-core";
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
const idle = () => page.waitForFunction(() => !document.querySelector(".busy"), null, { timeout: 240000 });
await page.goto("http://localhost:5173");

// P1
await page.getByText("Coffee shop sales (CSV)").click();
await page.waitForSelector(".busy"); await idle();
console.log("summary:", (await page.textContent(".summary .muted")).trim());

// P2
await page.fill(".prompt-bar input", "total revenue per month, one line per store");
await page.click(".prompt-bar button[type=submit]");
await page.waitForSelector(".busy"); await idle();
await page.waitForSelector(".chart svg", { timeout: 20000 });
console.log("chart rendered:", await page.textContent(".chart-head"));

// P4
await page.fill(".refine > input", "only show one product at a time, chosen from a dropdown");
await page.click(".refine button[type=submit]");
await page.waitForSelector(".busy"); await idle();
console.log("widgets:", await page.locator(".widget").count(), "| error:", await page.locator(".error").allTextContents(), "| notice:", await page.locator(".notice").allTextContents());

// P8/P10: interact with the widget's first select
const sel = page.locator(".widget-body select").first();
if (await sel.count()) {
  const opts = await sel.locator("option").allTextContents();
  await sel.selectOption({ index: Math.min(2, opts.length - 1) });
  await page.waitForTimeout(800);
  console.log("after widget event:", await page.textContent(".chart-head"), "| transforms:", await page.locator(".transforms li").allTextContents());
}

// P5 + P9/P11
await page.click(".segmented button:nth-child(2)");
await page.fill(".refine > input", "a slider for the minimum revenue per row to include");
await page.click(".refine button[type=submit]");
await page.waitForSelector(".busy"); await idle();
const slider = page.locator(".widget-body input[type=range]").last();
if (await slider.count()) {
  await slider.evaluate((el) => { el.value = String(Number(el.max || 100) * 0.4); el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitForTimeout(800);
  console.log("after slider:", await page.textContent(".chart-head"), "| transforms:", await page.locator(".transforms li").allTextContents());
}
console.log("widget errors:", await page.locator(".widget .error").allTextContents());

// P12: toggle the first transform off
const box = page.locator(".transforms input[type=checkbox]").first();
if (await box.count()) {
  await box.uncheck();
  await page.waitForTimeout(400);
  console.log("after toggle:", await page.textContent(".chart-head"));
}
await page.screenshot({ path: "/tmp/sx-main.png" });
await page.click("text=Process trace");
console.log("trace:\n" + (await page.locator(".trace li").allTextContents()).slice(0, 30).reverse().join("\n"));

// P3
await page.getByText("Bar chart spec (import)").click();
await page.waitForSelector(".busy"); await idle();
await page.waitForSelector(".chart svg", { timeout: 20000 });
console.log("imported:", await page.textContent(".chart-head"), (await page.textContent(".summary .muted")).trim());
await page.screenshot({ path: "/tmp/sx-import.png" });
await browser.close();
