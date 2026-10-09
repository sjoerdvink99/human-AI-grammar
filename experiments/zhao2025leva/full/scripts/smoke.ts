// End-to-end walk through processes 2–5 against a running server (real model calls).
import { DATASET } from "../server/dataset.ts";
import { applyFilter, captureSelectionContext } from "../shared/selection.ts";

const BASE = process.env.BASE ?? "http://localhost:3001";
const post = async (u: string, b: unknown = {}) => {
  const r = await fetch(BASE + u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  const j = await r.json();
  if (!r.ok) throw new Error(u + ": " + j.error);
  return j;
};
const task = "Find out why some cities get worse ratings than others";
const shot = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>').toString("base64");

const filter = { city: ["Lisbon"] };
const sel = { view: "bar" as const, kind: "category" as const, description: "city Lisbon", filter, ids: applyFilter(DATASET, filter) };
const ctx = captureSelectionContext(DATASET, sel, ["scatter", "bar", "timeline", "table"]);

await post("/api/history/reset");
console.log("P2 model select …");
const calls = await post("/api/direct/select", { task, context: ctx });
console.log(calls);
const computed = await post("/api/direct/compute", { calls, ids: sel.ids });
console.log("P2 tool_2:", computed.map((c: any) => c.description));
const assessed = await post("/api/direct/assess", { task, context: ctx, insights: computed });
console.log("P2 model evaluate:", assessed.map((a: any) => `${a.score} [${a.view}] ${a.explanation}`));
await post("/api/history/step", { task, step: { mode: "direct", task, selection: ctx.selection, insights: assessed.slice(0, 3).map((a: any) => ({ text: a.explanation, detail: a.description, ids: a.ids, view: a.view })), screenshots: [shot] } });

console.log("P3 …");
const types = await post("/api/questions/types", { task, context: ctx });
const qs = await post("/api/questions/propose", { task, context: ctx, types });
console.log(types, qs);
const findings = await post("/api/questions/analyze", { task, context: ctx, ids: sel.ids, question: qs[0] });
console.log(findings);
await post("/api/history/step", { task, step: { mode: "question", task, question: qs[0], selection: ctx.selection, insights: findings.map((f: any) => ({ text: f.finding, detail: "", ids: f.evidence, view: f.view })), screenshots: [shot] } });

console.log("P4 …");
const ans = await post("/api/ask", { question: "Which city has the highest average price?", viewState: { description: "Lisbon selected", selectionIds: sel.ids } });
console.log(ans);

console.log("P5 …");
const h = await post("/api/history/end");
const ex = await post("/api/report/extract", { roundId: h.rounds[0].id });
const refs = ex.screenshots.map(({ name, caption }: any) => ({ name, caption }));
const draft = await post("/api/report/draft", { selectedHistory: ex.selectedHistory, screenshots: refs });
console.log(draft.slice(0, 800));
const latex = await post("/api/report/latex", { draft, screenshots: refs });
console.log(latex.slice(0, 800));
const slides = await post("/api/report/render", { latex, screenshots: ex.screenshots });
console.log(slides.length, "slides:", slides.map((s: any) => s.title));
console.log("missing figures:", slides.filter((s: any) => s.html.includes("missing figure")).length);
await post("/api/history/reset");
