import { test } from "node:test";
import assert from "node:assert/strict";
process.env.MODEL_PROVIDER = "offline";
const { state } = await import("../state.ts");
const { validateDescriptionFeatures, DESCRIPTION_DIMENSIONS } = await import("../model/descriptionFeatures.ts");

test("process 1 runs end to end", async () => {
  const t = Date.now();
  await state.runProcess1();
  assert.ok(state.pipeline.every((s) => s.status === "done"), JSON.stringify(state.pipeline));
  const v = state.version(1);
  console.log("process1 ms", Date.now() - t, v.performance.map((p) => `${p.metric}=${p.value.toFixed(3)}`).join(" "), "paths", v.interpretivePaths.length, "metapaths", v.trainedModel.metapaths.length);
  console.log("top10", v.predictions.filter((p) => !p.known).slice(0, 10).map((p) => `${p.geneA}-${p.geneB}${p.heldOut ? "*" : ""} ${p.score.toFixed(2)}`).join(", "));
  assert.equal(state.currentVersion, 1);
});

test("process 3 refine loop: modify, retrain, compare, decide", async () => {
  const mv = state.version(1);
  const metapath = mv.trainedModel.metapaths[0];
  const round = await state.refine({ metapath, action: "exclude_metapath" }, "suspect shortcut");
  assert.equal(round.to, 2);
  assert.ok(state.version(2).trainedModel.excludedMetapaths.includes(metapath));
  await assert.rejects(state.refine({ metapath, action: "exclude_metapath" }, "x"));
  state.decide(round.id, "reverted");
  assert.equal(state.currentVersion, 1);
  const r2 = await state.refine({ metapath, action: "downweight_relation", relation: "associated_with", factor: 0.2 }, "disease edges too generic");
  state.decide(r2.id, "adopted");
  assert.equal(state.currentVersion, 3);
  assert.ok(state.knowledgeGraphs.get(3)!.edges.filter((e) => e.relation === "associated_with").every((e) => Math.abs(e.weight - 0.2) < 1e-9));
});

test("model_1 output validation rejects malformed replies", () => {
  assert.throws(() => validateDescriptionFeatures({ features: { A: [1, 2] } }, ["A"]));
  const ok = validateDescriptionFeatures({ features: { A: DESCRIPTION_DIMENSIONS.map(() => 2) } }, ["A"]);
  assert.ok(ok.A.every((x) => x === 1));
});
