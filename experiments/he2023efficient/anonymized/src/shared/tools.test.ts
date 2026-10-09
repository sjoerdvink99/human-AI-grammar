import { describe, expect, it } from "vitest";
import { sampleDataset } from "./sample.ts";
import {
  applyLabel, classesOf, evaluateSelection, extractSelectedPoints, normaliseProbs,
  selectTopViews, translateSpecToViews, uniformPredictions,
} from "./tools.ts";
import { DESCRIPTOR_NAMES } from "./types.ts";
import type { ViewSpec } from "./types.ts";

const ds = sampleDataset();
const preds = uniformPredictions(ds, classesOf(ds));
const spec: ViewSpec = { features: ds.features.slice(0, 4), focus: "uncertainty", targetClass: "normal", maxViews: 2, note: "" };

describe("tool steps", () => {
  it("sample has seed labels from 3 classes", () => {
    expect(ds.rows).toHaveLength(180);
    expect(classesOf(ds)).toEqual(["bearing_fault", "normal", "overheating"]);
  });

  it("tool_1 translate makes one view per feature pair with descriptors in 0..1", () => {
    const views = translateSpecToViews(ds, preds, spec);
    expect(views).toHaveLength(6);
    for (const v of views) for (const d of DESCRIPTOR_NAMES) {
      expect(v.descriptors[d]).toBeGreaterThanOrEqual(0);
      expect(v.descriptors[d]).toBeLessThanOrEqual(1);
    }
  });

  it("tool_2 select keeps the top-k by score", () => {
    const views = translateSpecToViews(ds, preds, spec);
    const scores = views.map((v, i) => ({ viewId: v.id, score: i / 10, reason: "" }));
    const top = selectTopViews(views, scores, 2);
    expect(top.map((v) => v.id)).toEqual([views[5].id, views[4].id]);
  });

  it("tool_2 extract unions regions and picks; tool_2 evaluate summarises", () => {
    const views = translateSpecToViews(ds, preds, spec);
    const v = views[0];
    const region = { id: "g", viewId: v.id, x0: -1e9, x1: 1e9, y0: -1e9, y1: 1e9 };
    const all = extractSelectedPoints(ds, views, [region], [{ viewId: v.id, rowId: ds.rows[0].id }]);
    expect(all).toHaveLength(ds.rows.length);
    expect(all.find((s) => s.rowId === ds.rows[0].id)).toMatchObject({ viaRegion: true, viaPick: true });
    const stats = evaluateSelection(ds, preds, all);
    expect(stats.count).toBe(180);
    expect(stats.unlabelled).toBe(174);
    expect(stats.meanEntropy).toBeGreaterThan(0.9);
    const labelled = applyLabel(ds, all.slice(0, 3), "normal");
    expect(labelled.rows.slice(0, 3).every((r) => r.label === "normal")).toBe(true);
  });

  it("normaliseProbs validates model output", () => {
    expect(normaliseProbs([1, 1], 2)).toEqual([0.5, 0.5]);
    expect(normaliseProbs([1], 2)).toBeNull();
    expect(normaliseProbs(["x", 1], 2)).toBeNull();
  });
});
