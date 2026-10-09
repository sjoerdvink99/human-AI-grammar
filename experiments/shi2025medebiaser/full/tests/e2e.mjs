// End-to-end walk through processes 1–3 in a headless browser.
// Start the server first (./run.sh), then: cd tests && npm install && node e2e.mjs
import { chromium } from "playwright";

const URL = process.env.URL || "http://localhost:8000/";
const OUT = process.env.OUT || ".";
const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const p = await b.newPage({ viewport: { width: 1440, height: 1000 } });
const errs = [];
p.on("pageerror", (e) => errs.push(String(e)));
p.on("dialog", (d) => { errs.push("dialog: " + d.message()); d.accept(); });

// Process 1
await p.goto(URL);
await p.click("#load-sample");
await p.waitForSelector("#label-stats svg");
await p.screenshot({ path: `${OUT}/1-setup.png`, fullPage: true });
await p.fill("input[name=epochs]", "6");
await p.click("#train-btn");
await p.waitForSelector("#tab-inspect.active", { timeout: 180000 });
await p.waitForSelector("#ranked-table table");

// Process 2 (+3): focus label, ranking, select, draw polygons, approve one heatmap
await p.selectOption("#focus-label", "effusion");
await p.selectOption("#ranking-criterion", "confidence");
await p.waitForTimeout(800);
const total = (await p.$$("#ranked-table tr[data-im]")).length;
let n = 0;
for (let i = 0; i < total && n < 5; i++) {
  const r = (await p.$$("#ranked-table tr[data-im]"))[i];
  if ((await r.$eval("td:nth-child(6)", (e) => e.textContent)) !== "present") continue;
  await (await r.$(".sel")).click();
  n++;
  await p.waitForSelector("#cv");
  if (n <= 4) {
    const box = await (await p.$("#cv")).boundingBox();
    for (const [x, y] of [[0.15, 0.55], [0.85, 0.55], [0.85, 0.88], [0.15, 0.88]])
      await p.mouse.click(box.x + x * box.width, box.y + y * box.height);
    await p.click("#save-poly");
  } else {
    await p.click("#approve"); // process 3
  }
  await p.waitForTimeout(400);
}
await p.screenshot({ path: `${OUT}/2-inspect.png` });
await p.click("#finetune-btn");
await p.waitForSelector("#tab-review.active", { timeout: 180000 });
await p.waitForSelector(".compare img");
await p.waitForTimeout(1500);
await p.fill("#tech-review", "Attention moved off the corner marker onto the lung bases.");
await p.click("#save-review");
await p.waitForTimeout(300);
await p.screenshot({ path: `${OUT}/3-review.png`, fullPage: true });
await p.click("#d-accept");
await p.waitForSelector("#tab-inspect.active", { timeout: 120000 });
await p.waitForTimeout(800);
const pill = await p.textContent("#current-version");
console.log("after loop, current:", pill);
console.log("page errors:", errs);
await b.close();
if (errs.length || !pill.includes("classifier_")) process.exit(1);
