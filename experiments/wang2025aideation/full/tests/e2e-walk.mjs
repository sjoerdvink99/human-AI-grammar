// End-to-end walk through processes 1, 3, 4, 5, 6, 7 (and 2 with --image <path>) in the running app.
// Usage: npm run dev (in another shell) then `node tests/e2e-walk.mjs [--image path.png]`
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:5173";
const OUT = process.env.SHOT_DIR ?? "server/data";
const imageArg = process.argv.indexOf("--image");
const imagePath = imageArg > 0 ? process.argv[imageArg + 1] : undefined;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
page.on("pageerror", (e) => log("PAGE ERROR", e.message));
await page.goto(BASE);
await page.evaluate(() => localStorage.clear());
await page.reload();

// Process 1 (or 2): design_instruction → Brainstorm
await page.fill("#design-instruction", "A mountain monastery built around a frozen waterfall, for a fantasy RPG");
if (imagePath) await page.setInputFiles('input[type="file"]', imagePath);
if (imagePath) await page.waitForSelector(".input-image img");
await page.click("button.primary");
log("brainstorm started");
await page.waitForSelector(".round .card:not(.skeleton)", { timeout: 300_000 });
log("descriptions:", await page.locator(".round .card:not(.skeleton)").count());

// Process 3: select an idea; wait for keywords
await page.locator(".round .card:not(.skeleton)").first().click();
await page.waitForSelector(".detail-panel .chip", { timeout: 300_000 });
log("keywords:", await page.locator(".detail-panel .chip").count());

// Process 4: click a keyword → 50 references, scroll for more
await page.locator(".detail-panel .chip").nth(1).click();
await page.waitForSelector(".ref-grid .ref", { timeout: 60_000 });
log("references:", await page.locator(".ref-grid .ref").count());
await page.locator(".ref-grid .ref").last().scrollIntoViewIfNeeded();
await page.waitForFunction(() => document.querySelectorAll(".ref-grid .ref").length > 50, null, { timeout: 60_000 }).catch(() => {});
log("references after scroll:", await page.locator(".ref-grid .ref").count());

// Process 5: pick a reference → Combine
await page.locator(".ref-grid .ref").first().click();
await page.click(".combine-bar button.primary");
log("combine started");

// Process 6: refine by instruction
await page.click(".tabs button:has-text('Refine by instruction')");
await page.fill(".tab-body textarea", "make it a stormy night lit by lanterns");
await page.click(".tab-body button.primary");
log("refine started");

// Process 7: related scene
await page.click(".tabs button:has-text('Related scene')");
await page.fill(".tab-body textarea", "the inner courtyard of this monastery");
await page.click(".tab-body button.primary");
log("next scene started");

// Wait for every round to finish
await page.waitForFunction(
  () => document.querySelectorAll(".round").length >= 4 && document.querySelectorAll(".round .spinner").length === 0,
  null,
  { timeout: 900_000, polling: 2000 },
);
const rounds = await page.$$eval(".round", (rs) =>
  rs.map((r) => ({
    kind: r.querySelector(".kind-badge")?.textContent,
    cards: r.querySelectorAll(".card:not(.skeleton)").length,
    images: r.querySelectorAll(".card .thumb img").length,
    status: r.querySelector(".step")?.textContent?.trim(),
  })),
);
console.table(rounds);

// Loop close (process 5/6): select a variation from the refine round → it becomes the opened idea
const refineCard = page.locator(".kind-refine .card").first();
await refineCard.click();
log("opened refined variation:", await page.locator(".detail-panel h2").textContent());
await page.screenshot({ path: `${OUT}/walk.png` });
await browser.close();
