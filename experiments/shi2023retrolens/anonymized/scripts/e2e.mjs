// Walk through every process in the running app (needs the server on $URL).
import { chromium } from "playwright";
const URL = process.env.URL ?? "http://localhost:3001";
const shots = process.env.SHOTS ?? "/tmp";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
await p.goto(URL);
await p.evaluate(() => localStorage.clear());
await p.reload();
// process 1
console.log("P1 labels:", await p.locator(".analysis-labels").innerText());
// process 6
await p.getByRole("button", { name: "detailed", exact: true }).click();
await p.getByRole("button", { name: "overview", exact: true }).click();
console.log("P6 config edited (detail=overview)");
// process 2
await p.getByRole("button", { name: "Generate flowcharts" }).click();
await p.waitForSelector(".card", { timeout: 280000 });
console.log("P2 cards:", await p.locator(".card").count(), "| version:", await p.locator(".version-list button.on").innerText());
await p.screenshot({ path: `${shots}/after-generate.png` });
// process 4
const use = p.getByRole("button", { name: "Use this flowchart" });
if (await use.count()) {
  await use.first().click();
  console.log("P4 version:", await p.locator(".version-list button.on").innerText());
}
// process 5
const nodes = p.locator(".graph-pane .node");
console.log("nodes:", await nodes.count());
await nodes.nth(2).click();
await nodes.nth(4).click({ modifiers: ["Shift"] });
await p.getByRole("button", { name: "Find candidate groups" }).click();
console.log("P5 ranked:", await p.locator(".ranked li").count());
await p.locator(".ranked li").first().click();
await p.screenshot({ path: `${shots}/group-preview.png` });
await p.getByRole("button", { name: /^Collapse/ }).click();
console.log("P5 version:", await p.locator(".version-list button.on").innerText(), "| nodes now:", await nodes.count());
await p.screenshot({ path: `${shots}/after-group.png` });
// process 3
await p.getByRole("button", { name: "Decompose" }).click();
await p.locator(".line").nth(20).click();
await p.locator(".decompose .node").nth(1).click();
await p.locator(".decompose .node").nth(0).click(); // adds a back edge part 2 → part 1
console.log("P3 parts:", await p.locator(".part-card").count(), "| part-graph edges:", await p.locator(".decompose polyline").count());
await p.screenshot({ path: `${shots}/decompose.png` });
await b.close();
