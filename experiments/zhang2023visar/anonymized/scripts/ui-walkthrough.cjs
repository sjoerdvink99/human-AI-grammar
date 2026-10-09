// Browser walkthrough of every process against the running app (npm run dev) with the real model.
// Requires playwright (not a project dependency): NODE_PATH=<dir with playwright> node scripts/ui-walkthrough.cjs
// Optionally set CHROME=<path to a chromium binary>.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
  p.on("pageerror", (e) => console.log("PAGEERROR", e.message));
  p.setDefaultTimeout(150000);
  await p.goto(process.env.URL ?? "http://localhost:5173");
  await p.evaluate(() => localStorage.clear());
  await p.reload();
  const selectIn = (selector, from, to) =>
    p.evaluate(
      ([s, a, z]) => {
        const t = document.querySelector(s);
        t.focus();
        t.setSelectionRange(a, z === -1 ? t.value.indexOf(".") + 1 : z);
        t.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      },
      [selector, from, to],
    );
  const pick = async (sel, i = 0) => (await p.$$(sel))[i].click();

  // P1
  await p.fill(".notes-text", "City parks reduce heat. Trees cool streets by 2-4C. Parks raise nearby property values, which can push out residents. Community gardens build social ties.");
  await selectIn(".notes-text", 0, 22);
  await p.click("text=Build outline around this");
  await p.waitForSelector(".wizard .candidates li");
  await pick(".wizard .candidates li", 0);
  await pick(".wizard .candidates li", 1);
  await p.click("text=Suggest supporting points");
  await p.waitForSelector(".wizard .group");
  await p.click('button:text-is("Build outline")');
  await p.waitForSelector(".tree .trow");
  console.log("P1 outline nodes:", await p.$$eval(".tree .trow", (r) => r.length));
  // P2
  await selectIn(".notes-text", 117, 152);
  await p.click("text=/Add to outline under/");
  console.log("P2 from-notes nodes:", await p.$$eval(".tag", (t) => t.filter((x) => x.textContent === "from notes").length));
  // P4
  await p.click("text=Write draft from outline");
  await p.waitForSelector(".doc .section textarea");
  console.log("P4 sections:", await p.$$eval(".doc .section", (s) => s.length));
  // P16
  await pick(".tree .tnode.d2 > .trow");
  console.log("P16 highlighted:", await p.$$eval(".backdrop mark", (m) => m.map((x) => x.textContent.slice(0, 60))));
  // P3 + P5
  await p.dblclick(".tree .tnode.d2 > .trow .ttext");
  await p.fill(".trow input", "Shade lowers pavement temperatures dramatically");
  await p.press(".trow input", "Enter");
  console.log("P3 → P5 button:", await p.textContent(".draft-actions button"));
  await p.click(".draft-actions button.primary");
  await p.waitForSelector("text=Draft matches outline");
  console.log("P5 synced");

  const sel = (i) => pick(".tree .tnode.d1 > .trow", i);
  // P7
  await sel(0);
  await p.click("text=Expand with sub-points");
  await p.waitForSelector(".flow .candidates li");
  await pick(".flow .candidates li");
  await p.click("text=/Add 1 to outline/");
  await p.waitForSelector("text=/and updated the draft/");
  console.log("P7 ok; status:", await p.textContent(".draft-actions"));
  // P9
  await sel(0);
  await p.click("text=Suggest items next to this");
  await p.waitForSelector(".flow .candidates li");
  await pick(".flow .candidates li");
  await p.click("text=/Add 1 to outline/");
  await p.waitForSelector("text=/and updated the draft/");
  console.log("P9 ok; sections:", await p.$$eval(".doc .section", (s) => s.length));
  // P12
  await sel(1);
  await p.click("text=Alternative section texts");
  await p.waitForSelector(".flow .candidates li");
  await pick(".flow .candidates li", 1);
  await p.click("text=Use this version");
  console.log("P12 ok");
  // P10
  await sel(0);
  await p.click("text=Edit & fix related items");
  await p.fill(".flow textarea.small", "Trees and parks are the cheapest heat-wave defense a city has");
  await p.click("text=Apply edit & find related items");
  console.log("P10 related:", await p.$$eval(".related li", (l) => l.map((x) => x.textContent.slice(0, 40))));
  await pick(".related li button");
  await p.waitForSelector(".flow .candidates li");
  await pick(".flow .candidates li");
  await p.click("text=Apply revision");
  await p.waitForSelector(".related li.done");
  console.log("P10 note:", await p.$$eval(".tnote", (n) => n.map((x) => x.textContent)));
  // P6
  await sel(1);
  await p.click(".node-actions >> text=Brainstorm");
  await p.waitForSelector(".flow .candidates li");
  await pick(".flow .candidates li");
  await p.click("text=/Ideas for 1 angle/");
  await p.waitForSelector(".flow .group .candidates li");
  await pick(".flow .group .candidates li");
  await p.click("text=/Collect 1 idea/");
  console.log("P6 summary:", (await p.textContent(".summary pre")).slice(0, 80));
  // P15 + P8
  await selectIn(".doc textarea", 0, -1);
  console.log("P15 match:", await p.textContent(".sel-bar.floating .hint"));
  await p.click("text=Critique & revise");
  await p.waitForSelector(".flow .candidates li");
  await pick(".flow .candidates li");
  await p.click("text=/Revise for/");
  await p.waitForSelector("text=Revisions");
  await (await (await p.$$(".flow .candidates"))[1].$("li")).click();
  await p.click("text=Replace passage");
  console.log("P8 first sentence:", (await p.inputValue(".doc textarea")).slice(0, 160));
  // P11
  const ta = await p.$(".doc textarea");
  await ta.click();
  await p.keyboard.press("End");
  await p.keyboard.type(" EDITED.");
  console.log("P11 ok:", (await ta.inputValue()).includes("EDITED."));
  // P13 + P14
  await selectIn(".doc textarea", 0, -1);
  const before = await p.inputValue(".doc textarea");
  await p.click("text=Rewrite with instruction");
  await p.fill(".flow textarea.small", "make it shorter");
  await p.click('.flow button:text-is("Rewrite")');
  await p.waitForSelector("text=/v1:/");
  await p.fill(".flow textarea.small", "make it a question");
  await p.click('.flow button:text-is("Rewrite")');
  await p.waitForSelector("text=/v2:/");
  await p.click("text=Apply selected version to draft");
  const after = await p.inputValue(".doc textarea");
  console.log("P13/14 start:", after.slice(0, 160), "| changed:", before !== after);
  await p.screenshot({ path: "docs/screenshot.png" });
  await b.close();
})().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
