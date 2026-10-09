// UI walkthrough of all four processes in a headless browser (needs a running server and a Chromium binary).
import { chromium } from "playwright-core";

const exe = process.env.CHROME_PATH!;
const base = process.env.BASE || "http://localhost:8787";
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector(".node");
await page.waitForSelector("table");

// P1: expand via + handle, modify label and link a column
await page.locator(".add-handle").first().click();
await page.getByLabel("Label").fill("Workload");
await page.getByLabel("Label").press("Enter");
await page.locator(".chip", { hasText: "weekly_hours" }).click();
console.log("P1 nodes:", await page.locator(".node").count());

// P2: suggest from data on Workload
await page.locator(".node", { hasText: "Workload" }).first().click();
await page.getByRole("button", { name: /Suggest from data/ }).first().click();
await page.getByRole("button", { name: "Suggest from data" }).last().click();
await page.waitForSelector("text=/Add \\d+ to map/", { timeout: 240000 });
console.log("P2 ghost nodes:", await page.locator(".node.ghost").count());
await page.locator("button", { hasText: /Add \d+ to map/ }).first().click();
console.log("P2 nodes after accept:", await page.locator(".node:not(.ghost)").count());

// P3: suggest from knowledge on root
await page.locator(".node").first().click();
await page.getByRole("button", { name: /P3/ }).click();
await page.getByRole("button", { name: "Suggest from knowledge", exact: true }).click();
await page.waitForSelector("div:not([hidden]) >> text=/Add \\d+ to map/", { timeout: 240000 });
await page.screenshot({ path: "docs/screenshot-p3.png" });
await page.locator("div:not([hidden]) > .panel button", { hasText: /Add \d+ to map/ }).click();
console.log("P3 nodes after accept:", await page.locator(".node:not(.ghost)").count());

// P4: operationalize Workload
await page.locator(".node", { hasText: "Workload" }).first().click();
await page.getByRole("button", { name: /P4/ }).click();
await page.getByRole("button", { name: "Operationalize", exact: true }).click();
await page.waitForSelector("text=/Round \\d (✓|✗)/", { timeout: 400000 });
await page.waitForFunction(() => !document.querySelector(".phase"), null, { timeout: 400000 });
console.log("P4 rounds:", await page.locator(".rounds .seg button").allTextContents());
console.log("P4 exec:", await page.locator(".exec").textContent());
await page.screenshot({ path: "docs/screenshot-p4.png" });
await browser.close();
