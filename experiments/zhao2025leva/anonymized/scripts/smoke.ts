// Walks every process once against the running server (model steps included).
import { coffeeOrders } from "../shared/sample";
import { extractViews, initialDashboard, profileData, summarizeSelection } from "../shared/tools";
import type { DataSelection } from "../shared/types";

const base = process.env.BASE ?? "http://localhost:3001";
async function post(path: string, body: unknown) {
  const t = Date.now();
  const res = await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json();
  console.log(`${path} ${res.status} ${Date.now() - t}ms`, JSON.stringify(json).slice(0, 400));
  if (!res.ok) throw new Error(json.error);
  return json;
}
const r6 = coffeeOrders();
const r1 = profileData("Coffee orders", r6);
const r8 = initialDashboard(r1);
const r5 = "Understand what drives customer ratings.";
const r9: DataSelection = { viewId: "v2", field: "store", kind: "point", values: ["Airport"] };
const r10 = summarizeSelection(r6, r1, r9);
const ctx = { r1, r5, r8, r10, r6sample: r6.filter((r) => r.store === "Airport").slice(0, 40) };

const which = process.argv[2] ?? "all";
if (which === "all" || which === "p1") await post("/api/p1/suggest", { r1 });
if (which === "all" || which === "p2") {
  const { r11 } = await post("/api/p2/select-analyses", ctx);
  const { r12 } = await post("/api/p2/run-analyses", { r1, r6, r9, r11 });
  await post("/api/p2/evaluate", { ...ctx, r12 });
}
if (which === "all" || which === "p3") {
  const { r14 } = await post("/api/p3/focus", ctx);
  const { r15 } = await post("/api/p3/questions", { ...ctx, r14 });
  await post("/api/p3/answer-charts", { ...ctx, r16: r15[0] });
}
if (which === "all" || which === "p4") await post("/api/p4/ask", { r1, r6, r8, r18: "Which store has the lowest ratings, and in which months is cold brew most popular?" });
if (which === "all" || which === "p5") {
  const r24 = extractViews(r8, ["v1", "v2", "v3"], r6, r1);
  const { r26 } = await post("/api/p5/narrative", { r24 });
  await post("/api/p5/html", { r26, charts: r24.views.map((v) => ({ id: v.id, title: v.spec.title })) });
}
