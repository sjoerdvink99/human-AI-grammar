// Walks once through every process in the running app (http://localhost:3001 by default) with a headless
// Chromium and saves screenshots to data/screens/. Requires a Playwright Chromium in the local cache.
// Usage: NODE_ENV=production npm start  (in another shell), then: node scripts/ui-walkthrough.mjs
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";

const URL = process.env.APP_URL ?? "http://localhost:3001";
const OUT = "data/screens";
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
const LONG = 300_000;
const shot = (n) => page.screenshot({ path: `${OUT}/${n}.png`, fullPage: true });
const tab = (name) => page.getByRole("button", { name: new RegExp(name) }).first().click();
const failIfError = async () => { const e = page.locator(".error"); if (await e.count()) throw new Error(await e.first().innerText()); };
const step = async (label, fn) => { const t = Date.now(); await fn(); await failIfError(); console.log(`✓ ${label} (${((Date.now() - t) / 1000).toFixed(1)}s)`); };

await page.goto(URL);
await step("P1 build outline", async () => {
  await page.getByRole("button", { name: "Load sample" }).click();
  await page.getByRole("button", { name: /Build story outline/ }).click();
  await page.getByRole("button", { name: /Save as r7_2/ }).waitFor({ timeout: LONG });
  await tab("1 · Sources"); await shot("p1-sources"); await tab("2 · Outline");
});
await step("P2 modify outline", async () => {
  const title = page.locator("label.field input").first();
  await title.fill((await title.inputValue()) + " (edited)");
  await page.getByRole("button", { name: /Save as r7_2/ }).click();
  await page.getByText(/r7_2:/).waitFor();
  await shot("p2-outline");
});
await step("P3 script + illustrations", async () => {
  await tab("3 · Script");
  await page.getByRole("button", { name: /Script \+ illustrations/ }).click();
  await page.locator(".gallery .card img").first().waitFor({ timeout: LONG });
  await page.locator(".busy").waitFor({ state: "detached", timeout: LONG });
});
await step("P4 select, modify prompt, regenerate", async () => {
  await page.locator(".gallery .card img").first().click();
  const ta = page.locator("textarea").last();
  await ta.fill((await ta.inputValue()) + ", at night with stars");
  await page.getByRole("button", { name: /Generate variant/ }).click();
  await page.locator(".gallery.small .card img").first().waitFor({ timeout: LONG });
  await shot("p3-p4-story");
});
await step("P5 catalog match", async () => {
  await tab("4 · Data");
  await page.getByRole("button", { name: /Find dataset/ }).click();
  await page.getByText(/Working dataset/).waitFor();
  await page.locator("table.data").last().waitFor();
  await shot("p5-data");
});
await step("P7 chart", async () => {
  await tab("5 · Chart");
  await page.getByRole("button", { name: /Generate chart/ }).click();
  await page.locator("img[alt=chart]").waitFor({ timeout: LONG });
});
await step("P8 modify data/config + re-render", async () => {
  await page.locator("input[placeholder='(from spec)']").fill("Edited chart title");
  await page.getByRole("button", { name: /Re-render/ }).click();
  await page.getByText("r20_2 (current)").waitFor({ timeout: 30_000 });
  await shot("p7-p8-chart");
});
await step("P9 narrate & animate", async () => {
  await tab("6 · Animate");
  await page.getByRole("button", { name: /Narrate & animate/ }).click();
  await page.locator(".player svg").waitFor({ timeout: LONG });
  await page.locator(".busy").waitFor({ state: "detached", timeout: LONG });
});
await step("P10 modify segments + replay", async () => {
  const ta = page.locator(".segment textarea").first();
  await ta.fill((await ta.inputValue()) + " Remarkable.");
  await page.getByRole("button", { name: /Apply edits/ }).click();
  await page.locator("select option[value='1']").waitFor({ state: "attached", timeout: 60_000 });
  await page.locator(".player .timeline button").nth(1).click();
  await shot("p9-p10-animate");
});
await step("P11+P12+P13 compose", async () => {
  await tab("7 · Compose");
  await page.getByRole("button", { name: /▶ Compose video/ }).click();
  await page.locator(".player.video img").waitFor({ timeout: LONG });
  await shot("p11-p13-compose");
});
await step("P6 upload table + model select", async () => {
  const { writeFileSync } = await import("node:fs");
  writeFileSync("data/sample-upload.csv", "country,year,solar_gw\nChina,2019,250\nChina,2022,393\nUSA,2019,76\nUSA,2022,113\nGermany,2022,67\nIndia,2022,63\n");
  await tab("4 · Data");
  await page.getByRole("button", { name: /Use my own table/ }).click();
  await page.locator("input[type=file]").setInputFiles("data/sample-upload.csv");
  await page.getByRole("button", { name: /Select relevant data/ }).click();
  await page.getByText(/\(selection\)/).waitFor({ timeout: LONG });
  await shot("p6-upload");
});
console.log(errors.length ? `console errors:\n${errors.join("\n")}` : "no console errors");
await browser.close();
