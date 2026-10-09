// End-to-end walkthrough of all four processes against a running server (makes real model calls).
// Usage: node scripts/e2e-walkthrough.mjs   (needs `playwright`; set PLAYWRIGHT_PATH to its index.mjs if not installed here)
// WARNING: resets the store.
const { chromium } = await import(process.env.PLAYWRIGHT_PATH || "playwright");
const base = process.env.BASE_URL || "http://localhost:3001";
const out = new URL("../docs/screenshots/", import.meta.url).pathname;

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await fetch(`${base}/api/reset`, { method: "POST" });
await p.goto(base);
await p.waitForTimeout(800);
console.log("landing tab:", await p.textContent(".tab.active"));

// Process 1
await p.click("text=Generate demo training set");
await p.waitForTimeout(800);
await p.click("text=Extract features & train");
await p.waitForSelector("text=Assessment model", { timeout: 240000 });
console.log("P1 trained");
await p.screenshot({ path: out + "1-train.png", fullPage: true });

// Process 2
await p.click("text=2 · Assess patients");
await p.click("text=Add demo patients");
await p.click("text=Patient E");
await p.click("text=Run assessment");
await p.waitForTimeout(1500);
await p.screenshot({ path: out + "2-running.png" });
await p.waitForSelector(".analysis", { timeout: 240000 });
console.log("P2 done");
await p.screenshot({ path: out + "2-analysis.png", fullPage: true });

// Process 3
for (const r of await p.$$(".therapist .assess-row")) await (await r.$("button:has-text('= system')")).click();
await p.fill(".therapist textarea", "Agree overall");
await p.click("text=Save assessment");
await p.waitForSelector("text=Saved");
console.log("P3 saved");

// Process 4
await p.click(".feat-row:has-text('Shoulder hiking')");
await p.selectOption(".feedback select", "compensation");
await p.check("text=Change the threshold");
await p.fill(".thr-editor input[type=number]", "2.5");
await p.click("text=Apply & re-score");
await p.waitForSelector(".rounds tbody tr:nth-child(2)");
console.log("P4 round:", await p.textContent(".rounds tbody tr:first-child"));
await p.screenshot({ path: out + "4-feedback.png", fullPage: true });
await p.click("text=Rules history");
await p.screenshot({ path: out + "rules-history.png", fullPage: true });
await b.close();
