// End-to-end walkthrough of every process against a running app (default http://localhost:3001).
// Needs `playwright` resolvable (e.g. NODE_PATH=/path/to/node_modules) and a Chromium build.
// Usage: CHROME=/path/to/chrome node e2e/walkthrough.cjs
const { chromium } = require("playwright");
const OUT = process.env.SHOTS || __dirname + "/shots";
require("fs").mkdirSync(OUT, { recursive: true });
const shot = (p, n) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const idle = (p, T) => p.waitForFunction(() => !document.querySelector(".progress"), null, { timeout: T });

(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
  p.on("pageerror", (e) => log("PAGEERROR", e.message));
  await p.goto(process.env.URL || "http://localhost:3001/");
  const T = 400_000;

  // P1
  await p.click("text=Generate & evaluate");
  await p.waitForSelector("text=Summary by criterion", { timeout: T });
  await idle(p, T);
  log("P1 chips:", await p.locator(".chip").count());
  // P8
  await p.locator(".chip").first().click();
  await p.waitForSelector(".drawer");
  log("P8 evidence marks:", await p.locator(".drawer mark").count());
  await shot(p, "1-workbench");
  // P7
  await p.click("text=✦ Suggest");
  await p.waitForSelector(".candidate", { timeout: T });
  await p.locator(".candidate input[type=checkbox]").first().check();
  await p.click("text=/Add 1 criteria/");
  log("P7 criteria now:", await p.locator(".criterion").count());
  // P6
  await p.click("text=From library");
  await p.locator(".candidate input[type=checkbox]").first().check();
  await p.click("text=/Add 1 criteria/");
  log("P6 criteria now:", await p.locator(".criterion").count());
  // P5
  await p.click("button:text-is('Write')");
  await p.fill("input[placeholder^='Name']", "Mentions next step");
  await p.click("text=Add criterion");
  log("P5 criteria now:", await p.locator(".criterion").count());
  // P1 loop: modify prompt, run again → second history point
  await p.fill("textarea.prompt", (await p.inputValue("textarea.prompt")) + "\nAlways end with a question.");
  await p.click("text=Run again");
  await p.waitForFunction(() => document.querySelectorAll(".linechart .pt").length >= 2, null, { timeout: T });
  // P14
  await p.locator(".linechart .pt").first().click();
  await p.click("text=Restore these configurations");
  log("P14 criteria after restore:", await p.locator(".criterion").count());

  // P3, P4, P2
  await p.click("button.tab:text-is('Dataset')");
  await p.click("button:text-is('Cluster')");
  await p.waitForSelector(".cluster-row", { timeout: T });
  log("P3 clusters:", await p.locator(".cluster-row").count());
  await shot(p, "2-dataset");
  await p.click("text=Use as test inputs");
  await p.locator("table.data tbody tr").last().click();
  log("P2/P4:", await p.locator(".panel-head h3").last().innerText());

  // P9
  await p.click("button.tab:text-is('Validate judge')");
  await p.locator("label:has-text('Sample size') input").fill("2");
  await p.click("text=Sample from workbench outputs");
  for (const btn of await p.locator(".seg button:has-text('pass')").all()) await btn.click();
  await p.click("text=Run judge on these items");
  await p.waitForSelector("text=Agreement per criterion", { timeout: T });
  await idle(p, T);
  await shot(p, "3-validate");
  log("P9 agreement bars:", await p.locator(".bar-row").count());

  // P10–P13
  await p.click("button.tab:text-is('Experiment')");
  await p.locator("label:has-text('Inputs per cluster') input").fill("1");
  await p.click("text=Run experiment");
  await p.waitForSelector(".heatmap", { timeout: T });
  await idle(p, T);
  await p.locator(".heatmap .cell:not([disabled])").first().click();
  log("P12 drill-down shown:", await p.locator("h3:has-text('Outputs:')").count());
  await p.click("button:has-text('Audit judge')");
  await p.waitForSelector(".panel:has-text('Judge audit') .bar-row", { timeout: T });
  await idle(p, T);
  await p.locator(".panel:has-text('Judge audit') .bar-row").first().click();
  log("P13 verdicts shown:", await p.locator("h3:has-text('Audit verdicts')").count());
  await shot(p, "4-experiment");

  // P15
  await p.click("button.tab:text-is('Evaluate logs')");
  await p.fill("textarea", '{"input":"Where is my parcel?","output":"No idea."}\n{"input":"Refund please","output":"Sorry to hear that! I have started a refund; you will see it in 3-5 days."}');
  await p.click("text=Load pairs");
  await p.click("button.primary:text-is('Evaluate')");
  await p.waitForSelector("h3:has-text('Summary')", { timeout: T });
  await idle(p, T);
  await shot(p, "5-import");
  log("P15 score badges:", await p.locator(".badge").count());
  await b.close();
})().catch((e) => { console.error("FAILED", e.message); process.exit(1); });
