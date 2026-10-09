// Walks through every model operation of design.json against a running server (npm run server).
// Usage: npx tsx scripts/smoke.ts
import { composeFromRecommendations, draftRequestItem, emptyOutline, orderedIds, updateNodeText } from "../src/shared/outline";
import { draftToPlainText, emptyDraft, mergeBlocks } from "../src/shared/draft";

const BASE = process.env.BASE || "http://localhost:8787";
async function post(path: string, body: unknown): Promise<any> {
  const t = Date.now();
  const r = await fetch(BASE + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  console.log(`${r.ok ? "✓" : "✗"} ${path} (${Date.now() - t} ms)`, JSON.stringify(j).slice(0, 160));
  if (!r.ok) throw new Error(j.error);
  return j;
}

const text = "Cities should ban private cars from their centers. Streets are dangerous, loud and polluted.";
const argument = "Cities should ban private cars from their centers.";

const { aspects } = await post("/api/aspects", { text, argument }); // P1
const sel = aspects.slice(0, 2);
const { points } = await post("/api/discussion-points", { text, argument, aspects: sel }); // P1
let { outline } = composeFromRecommendations(emptyOutline(), argument, sel, points.slice(0, 3));
const ids = orderedIds(outline);
const { blocks } = await post("/api/drafts", { items: ids.map((id) => draftRequestItem(outline, id)) }); // P4
let draft = mergeBlocks(emptyDraft(), outline, blocks.filter((b: any) => b.text));
const leaf = ids[2];
const c = () => ({ outline, draft, nodeId: leaf });
await post("/api/elaborate-aspects", c()); // P6
await post("/api/elaborate-points", { ...c(), aspects: ["Children's safety"] }); // P6
await post("/api/counterarguments", c()); // P7
await post("/api/evidence", c()); // P9
const { fallacies } = await post("/api/fallacies", { draftText: draftToPlainText(draft, outline), block: draft.blocks[leaf].text }); // P8
if (fallacies.length) await post("/api/fallacy-revisions", { draftText: "", block: draft.blocks[leaf].text, fallacies: fallacies.slice(0, 1) }); // P8
outline = updateNodeText(outline, ids[1], "Economic benefits for local shops"); // P10 parent change
await post("/api/replacement-topics", { outline, draft, nodeId: ids[2] }); // P10
await post("/api/drafts", { items: [draftRequestItem(outline, ids[2], true)] }); // P10
await post("/api/alternatives", c()); // P12
await post("/api/refine", { block: draft.blocks[leaf].text, instruction: "Make it shorter", history: [] }); // P13
console.log("smoke test complete");
