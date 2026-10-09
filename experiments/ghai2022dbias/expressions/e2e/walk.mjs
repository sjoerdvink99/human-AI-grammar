// Browser walk-through of all seven processes.
// Usage: PLAYWRIGHT=/path/to/node_modules/playwright-core/index.mjs node e2e/walk.mjs  (server on :8765)
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright-core");
const URL = process.env.URL || "http://localhost:8765/";
const OUT = process.env.OUT || ".";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1500, height: 1100 } });
const errs = [];
p.on("pageerror", (e) => errs.push(e.message));
p.on("console", (m) => m.type() === "error" && errs.push(m.text()));
const status = async () => (await p.textContent("#status")).trim();
const wait = () => p.waitForTimeout(700);
const node = (n) => p.locator("#graph .node", { has: p.locator(`text="${n}"`) }).locator("rect");
await p.goto(URL);

// process 1
await p.click("#use-sample"); await wait();
await p.check('#var-rows input.root[data-col="gender"]');
await p.click("#causal-settings button[type=submit]"); await wait();
console.log("P1:", await status(), "| edges:", await p.locator("#graph .edge").count(), errs);
await p.screenshot({ path: `${OUT}/1.png` });

// process 2
await node("department").click(); await node("hired").click(); await wait();
console.log("P2 add:", await p.textContent("#pending-text"), "|", await p.textContent("#bic-change"));
await p.click("#undo"); await wait();
await p.locator("#graph .edge path.hit").first().dispatchEvent("click"); await wait();
await p.click("#edge-delete"); await wait();
console.log("P2 delete:", await p.textContent("#pending-text"), "|", await p.textContent("#bic-change"));
await p.screenshot({ path: `${OUT}/2.png` });
await p.click("#keep"); await wait();
await p.locator("#history li button").first().click(); await wait();
console.log("P2 restore:", await p.textContent("#pending-text"), "|", await p.textContent("#bic-change"));
await p.click("#keep"); await wait();
console.log("P2 history:", await p.locator("#history li").count());
await p.click("#confirm-model"); await wait();
console.log("P2 refined:", await p.textContent("#refined-info"));

// process 3
await p.click("#modes button[data-mode=explore]"); await node("experience").click(); await wait();
console.log("P3 node bars:", await p.locator("#distribution svg rect").count());
await p.locator("#graph .edge path.hit").first().dispatchEvent("click"); await wait();
console.log("P3 edge chart:", await p.textContent("#distribution .chart-title"));
await p.screenshot({ path: `${OUT}/3.png` });

// process 4
await p.click("#modes button[data-mode=paths]"); await node("gender").click(); await wait(); await node("hired").click(); await wait();
console.log("P4 paths:", await p.locator("#paths li").allTextContents());
await p.screenshot({ path: `${OUT}/4.png` });

// process 5
await p.click("#eval-settings button[type=submit]"); await wait();
console.log("P5:", (await p.textContent("#dashboard")).slice(0, 120));

// process 6
await p.click("#modes button[data-mode=debias]"); await wait();
const rows = p.locator("#debias-edges li");
console.log("P6 edges:", await rows.allTextContents());
await rows.nth(0).locator("button").click(); await wait();
await rows.nth(1).locator("button").click(); await wait();
await p.click("#generate"); await wait();
console.log("P6 generate:", await p.textContent("#debias-result"));
await p.click("#evaluate-choice button[data-value=original_label]");
await p.click("#evaluate-debiased"); await wait();
await rows.nth(0).locator("button").click(); await wait();
console.log("P6 after modify, download visible:", await p.isVisible("#download-box"), "|", await p.textContent("#debias-result"));
await p.click("#generate"); await wait();
await p.click("#evaluate-choice button[data-value=debiased_label]");
await p.click("#evaluate-debiased"); await wait();
console.log("P6 rounds:", await p.locator("#rounds li").allTextContents());
await p.screenshot({ path: `${OUT}/6.png`, fullPage: true });

// process 7
await p.click("#download-choice button[data-value=json]");
const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#download")]);
console.log("P7 download:", dl.suggestedFilename());
console.log("errors:", errs, "| status:", await status());
await b.close();
