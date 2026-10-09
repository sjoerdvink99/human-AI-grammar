// Scripted walk through all five processes in a headless browser.
// Usage: PLAYWRIGHT=<path to playwright module> CHROME=<chrome executable> node scripts/ui-walkthrough.cjs [url]
const { chromium } = require(process.env.PLAYWRIGHT ?? "playwright");
const path = require("node:path");
const OUT = path.join(__dirname, "..", ".screens");
const URL = process.argv[2] ?? "http://localhost:8790/";

(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  p.on("console", (m) => m.type() === "error" && console.log("CONSOLE", m.text()));
  await p.goto(URL);
  await p.click("text=Load sample notebook");
  await p.waitForSelector(".ov-cell");
  // process 1: [human select] cells 10..14 in the overview (click + shift-click)
  const cells = await p.$$(".ov-cell");
  await cells[9].click(); await cells[13].click({ modifiers: ["Shift"] });
  console.log("selected:", await p.textContent(".sel-bar b"));
  // process 2: [human specify] then generate
  await p.click("text=executive");
  await p.click("button:has-text('Generate slide from')");
  await p.waitForSelector(".editor .slide", { timeout: 120000 });
  console.log("title chips:", await p.$$eval(".chip", (els) => els.map((e) => e.textContent)));
  await p.screenshot({ path: OUT + "/1-generated.png" });
  // process 3: [human select] a title, [human modify] drag + edit
  const chips = await p.$$(".chip"); await chips[1].click();
  await p.waitForTimeout(200);
  console.log("title now:", await p.textContent(".editor .slide .el-title h2"));
  const el = await p.$(".editor .slide .el-bullets"); const bb = await el.boundingBox();
  await p.mouse.move(bb.x + 20, bb.y + 20); await p.mouse.down(); await p.mouse.move(bb.x + 60, bb.y + 50, { steps: 5 }); await p.mouse.up();
  await p.dblclick(".editor .slide .el-title");
  await p.fill(".el-edit", "My Edited Title"); await p.keyboard.press("Enter");
  console.log("versions:", await p.$$eval(".versions option", (o) => o.map((x) => x.textContent)));
  // process 5: [human modify] the output of cell 13, apply -> [tool modify]
  const texts = await p.$$(".nb-cell:nth-child(14) textarea.nb-text");
  await texts[0].fill("Accuracy: 0.912\n");
  await p.click("text=Apply notebook edits");
  await p.waitForSelector(".toast"); await p.waitForTimeout(300); console.log("toast:", await p.textContent(".toast"));
  console.log("stale bullets:", await p.$$eval(".editor .stale-badge", (e) => e.length));
  console.log("versions:", await p.$$eval(".versions option", (o) => o.map((x) => x.textContent)));
  await p.screenshot({ path: OUT + "/2-synced.png" });
  // process 4: [human select] template -> [tool translate] -> [human modify]
  await p.click("text=New from template"); await p.click(".tpl:has-text('Bullets + figure')");
  await p.dblclick(".editor .slide .el-title"); await p.fill(".el-edit", "Manual slide"); await p.keyboard.press("Enter");
  await p.dblclick(".editor .slide .el-image"); await p.click(".picker-grid button >> nth=0");
  console.log("manual elements:", await p.$$eval(".editor .slide .el", (e) => e.map((x) => x.className)));
  await p.screenshot({ path: OUT + "/3-manual.png" });
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
