// Drives the running app (npm start) through the human steps of process 3 and the review step of process 4.
// Usage: node scripts/ui-walkthrough.mjs [outDir]
import { chromium } from "playwright";
const out = process.argv[2] ?? "data/tmp";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1600, height: 1100 } });
await p.goto("http://localhost:3001/");
await p.waitForSelector(".patch-view");
// [human specify] patch_filter: only misclassified images
await p.click(".seg >> text=wrong");
const shown = await p.textContent(".filters .muted");
// [human select] drag a rectangle over the whole grid (only visible patches are selected)
const box = await p.locator(".patch-view").boundingBox();
await p.mouse.move(box.x + 2, box.y + 2);
await p.mouse.down();
await p.mouse.move(box.x + box.width - 2, box.y + box.height - 2, { steps: 5 });
await p.mouse.up();
const selText = await p.textContent(".concept-panel p.muted");
// [human specify] concept_name + [human assign] positive
await p.fill(".concept-panel input", "walkthrough concept");
await p.click("text=+ Label selected positive");
await p.waitForTimeout(800);
// a negative: click one correct patch
await p.click(".seg >> text=correct");
await p.locator(".patch:not(.dim)").first().click();
await p.click("text=− Label selected negative");
await p.waitForTimeout(800);
// optional crop of the first positive
await p.locator(".lab-btns button[title=crop]").first().click();
const area = await p.locator(".crop-area").boundingBox();
await p.mouse.move(area.x + 40, area.y + 40); await p.mouse.down(); await p.mouse.move(area.x + 200, area.y + 200, { steps: 4 }); await p.mouse.up();
await p.click("text=Use crop");
await p.waitForTimeout(800);
const pos = await p.textContent(".labeled h4 >> nth=0");
const neg = await p.textContent(".labeled h4 >> nth=1");
await p.screenshot({ path: `${out}/walkthrough.png` });
console.log(JSON.stringify({ shown, selText, pos, neg }));
// clean up the walkthrough concept
p.on("dialog", (d) => d.accept());
await p.click(".concept-panel >> text=Delete");
await p.waitForTimeout(500);
await b.close();
