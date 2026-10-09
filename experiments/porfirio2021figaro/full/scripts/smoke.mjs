// End-to-end smoke test: walks through all five processes in headless Chromium.
// Usage: npm run build && DATA_DIR=$(mktemp -d) PORT=3012 npm start &  then  CHROME=<path> node scripts/smoke.mjs
import { chromium } from "playwright-core";

const BASE = process.env.BASE ?? "http://localhost:3012";
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const page = await browser.newPage({ viewport: { width: 1500, height: 1000 } });
page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
page.on("dialog", (d) => d.accept());
import { mkdirSync } from "node:fs";
mkdirSync("smoke-shots", { recursive: true });
const shot = (n) => page.screenshot({ path: `smoke-shots/${n}.png`, fullPage: true });
const log = (...a) => console.log("•", ...a);

await page.goto(BASE);
await page.waitForSelector("canvas.tablet");

// Process 1 — draw two regions and project
const tablet = await page.$("canvas.tablet");
const tb = await tablet.boundingBox();
const sx = tb.width / 900, sy = tb.height / 560;
const dragOn = async (box, s, x0, y0, x1, y1) => {
  if (box.selector) { const b = await (await page.$(box.selector)).boundingBox(); box = b; s = { x: b.width / 900, y: b.height / 560 }; }
  await page.mouse.move(box.x + x0 * s.x, box.y + y0 * s.y);
  await page.mouse.down();
  await page.mouse.move(box.x + x1 * s.x, box.y + y1 * s.y, { steps: 8 });
  await page.mouse.up();
};
await dragOn(tb, { x: sx, y: sy }, 20, 20, 260, 540);
await dragOn(tb, { x: sx, y: sy }, 620, 20, 880, 540);
const names = await page.$$(".items input");
await names[0].fill("entrance");
await names[1].fill("desk");
await page.click("text=Project onto tabletop");
await page.waitForSelector(".projection-preview");
log("process 1: layout projected");
await shot(1);

// Process 2 — demonstrate a scene
await page.click("nav >> text=Demonstrate");
await page.click("text=● Record scene");
const table = await page.$("canvas.tabletop");
const bb = await table.boundingBox();
const s2 = { x: bb.width / 900, y: bb.height / 560 };
await dragOn({ selector: "canvas.tabletop" }, null, 180, 280, 120, 280); // human to entrance
await page.waitForTimeout(300);
await page.fill(".speak input.grow", "hello there");
await page.press(".speak input.grow", "Enter");
await page.selectOption(".speak select", "robot");
await page.fill(".speak input.grow", "Hi! Welcome to the lab.");
await page.press(".speak input.grow", "Enter");
const robotA = page.locator(".joystick.robot .pad-btn", { hasText: "A" });
await robotA.dispatchEvent("pointerdown");
await page.waitForTimeout(150);
await robotA.dispatchEvent("pointerup");
await page.waitForTimeout(300);
await dragOn({ selector: "canvas.tabletop" }, null, 720, 280, 200, 280); // robot approaches human
await page.waitForTimeout(400);
await page.click("text=■ Stop");
await page.waitForFunction(() => document.querySelectorAll(".pipeline li.done").length === 5 || document.querySelector(".pipeline .error"), null, { timeout: 120000 });
const rows = await page.$$eval(".scene-table tbody tr", (trs) => trs.map((t) => t.innerText.replace(/\s+/g, " ")));
log("process 2: scene rows\n   " + rows.join("\n   "));
await shot(2);

// Process 3 — resolve any flagged speech
await page.click("nav >> text=Resolve speech");
const selects = await page.$$(".card select");
for (const s of selects) await s.selectOption("greeting");
if (selects.length) await page.click("text=Apply labels to scene");
log(`process 3: resolved ${selects.length} flagged utterance(s)`);
await shot(3);

// Process 4 — synthesize
await page.click("nav >> text=Synthesize");
await page.click("button.primary:has-text('ynthesize')");
await page.waitForSelector("svg.graph");
log("process 4: traces\n" + (await page.$$eval("pre.code", (p) => p.map((x) => x.innerText).join("\n"))));
await shot(4);

// Process 5 — compile and run
await page.click("nav >> text=Deploy");
await page.click("text=Compile for robot");
await page.waitForSelector("pre.code");
log("process 5: listing\n" + (await page.$eval("pre.code", (p) => p.innerText)));
// put human where it was demonstrated, then run
const dt = await (await page.$("canvas.tabletop")).boundingBox();
const s5 = { x: dt.width / 900, y: dt.height / 560 };
await dragOn({ selector: "canvas.tabletop" }, null, 180, 280, 120, 280);
await page.click("text=▶ Run on robot");
await page.fill(".speak input.grow", "good morning!");
await page.press(".speak input.grow", "Enter");
await page.waitForFunction(() => document.querySelector(".log")?.innerText.includes("SAY"), null, { timeout: 120000 });
await page.waitForTimeout(4000);
log("robot log:\n   " + (await page.$eval(".log", (l) => l.innerText.split("\n").join("\n   "))));
await shot(5);
await browser.close();
