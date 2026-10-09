// UI smoke test: clicks through every tab and saves screenshots to data/work/shots.
// Needs a running server and Playwright installed globally:  node scripts/smoke_ui.mjs
import { createRequire } from "module";
import { mkdirSync } from "fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const out = new URL("../data/work/shots/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
const errs = []; p.on("pageerror", (e) => errs.push(e.message)); p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
await p.goto("http://localhost:8765/"); await p.waitForTimeout(1500);
await p.screenshot({ path: out + "1-overview.png" });
await p.click("[data-tab=patches]"); await p.click("#apply-filter"); await p.waitForTimeout(800);
await p.locator("#filtered .p").nth(0).click(); await p.locator("#filtered .p").nth(3).click({ modifiers: ["Shift"] });
const box = await (await p.$("#patch-view")).boundingBox();
await p.mouse.move(box.x + 20, box.y + 20); await p.mouse.down(); await p.mouse.move(box.x + 250, box.y + 250); await p.mouse.up(); await p.waitForTimeout(800);
await p.screenshot({ path: out + "2-patches.png" });
await p.click("[data-tab=concept]"); await p.click("#get-candidates"); await p.waitForTimeout(800);
await p.screenshot({ path: out + "3-concept.png" });
await p.click("[data-tab=analysis]"); await p.waitForTimeout(800); await p.screenshot({ path: out + "4-analysis.png" });
await p.click("[data-tab=compare]"); await p.waitForTimeout(500); await p.screenshot({ path: out + "5-compare.png" });
console.log("page errors:", errs);
await b.close();
