// Walks one round of the process against the running server (port 8787).
import { sampleDataset } from "../src/shared/sample.ts";
import { applyLabel, classesOf, evaluateSelection, extractSelectedPoints, selectTopViews, translateSpecToViews, uniformPredictions } from "../src/shared/tools.ts";
import type { ViewSpec } from "../src/shared/types.ts";

const post = async (u: string, b: unknown) => {
  const r = await fetch("http://localhost:8787" + u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const ds = sampleDataset();
const r2 = uniformPredictions(ds, classesOf(ds));
const r3: ViewSpec = { features: ds.features, focus: "uncertainty", targetClass: null, maxViews: 3, note: "" };
const r4 = translateSpecToViews(ds, r2, r3);
console.log("tool_1 translate:", r4.length, "views");
const r5 = await post("/api/view-model/train", { spec: r3, views: r4, history: [], datasetSummary: { rows: 180, labelled: 6, classes: classesOf(ds) } });
console.log("model_2 train:", r5);
const r6 = await post("/api/view-model/evaluate", { spec: r3, views: r4, viewModel: r5 });
console.log("model_2 evaluate:", r6.slice(0, 3));
const r7 = selectTopViews(r4, r6, 3);
console.log("tool_2 select:", r7.map((v) => v.id));
const v = r4.find((x) => x.id === "temperature|vibration")!;
const r8 = [{ id: "g1", viewId: v.id, x0: 75, x1: 100, y0: 0, y1: 4 }];
const r10 = extractSelectedPoints(ds, [v], r8, []);
const r11 = evaluateSelection(ds, r2, r10);
console.log("tool_2 extract/evaluate:", r11.count, r11);
const r1b = applyLabel(ds, r10, "overheating");
const t0 = Date.now();
const r2b = await post("/api/classifier/train", { dataset: r1b, previous: r2 });
console.log("model_1 train:", r2b.classes, "missing", r2b.missing, "in", (Date.now() - t0) / 1000, "s");
// accuracy vs. hidden truth is unknown here; report predicted class counts
const counts: Record<string, number> = {};
for (const p of Object.values(r2b.probs) as number[][]) { const k = r2b.classes[p.indexOf(Math.max(...p))]; counts[k] = (counts[k] ?? 0) + 1; }
console.log(counts);
