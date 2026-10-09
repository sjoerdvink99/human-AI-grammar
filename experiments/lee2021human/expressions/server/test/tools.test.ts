import { describe, expect, it } from "vitest";
import { extractFeatures, extractTrainingFeatures, TRAINING_COLUMNS } from "../src/tools/features.ts";
import { DEFAULT_RULES, executeRules, modifyRules, parseRules, RuleSyntaxError } from "../src/tools/rules.ts";
import { assignQuality, composeHybrid } from "../src/tools/hybrid.ts";
import { DEMO_PATIENTS, generateTrainingSet, sessionMotions } from "../src/tools/synthetic.ts";
import { extractJson } from "../src/model/provider.ts";
import { annotationsFromCsv, motionFromRows, motionToCsv, parseCsv } from "../src/csv.ts";

const healthy = sessionMotions("forward_reach", "right", { rom: 1, jerkiness: 0.05, compensation: 0.05 }, 1);
const impaired = sessionMotions("forward_reach", "right", { rom: 0.6, jerkiness: 0.8, compensation: 0.8 }, 2);

describe("tool_1 extract", () => {
  it("separates healthy and impaired motion", () => {
    const h = extractFeatures(healthy.affected_motion);
    const i = extractFeatures(impaired.affected_motion);
    expect(h.max_arm_elevation).toBeGreaterThan(i.max_arm_elevation + 30);
    expect(i.trunk_tilt_max).toBeGreaterThan(h.trunk_tilt_max + 8);
    expect(i.velocity_peaks).toBeGreaterThan(h.velocity_peaks);
    expect(h.velocity_peaks).toBe(2);
  });
  it("builds a training feature table with stats", () => {
    const { sessions } = generateTrainingSet(10, 3);
    const t = extractTrainingFeatures(sessions);
    expect(t.columns).toEqual(TRAINING_COLUMNS);
    expect(t.rows).toHaveLength(10);
    expect(t.std.every((s) => s > 0)).toBe(true);
  });
});

describe("assessment rules", () => {
  it("parses the default rules", () => {
    expect(parseRules(DEFAULT_RULES)).toHaveLength(7);
  });
  it("rejects unknown features", () => {
    expect(() => parseRules("rule x smoothness when affected.foo > 1")).toThrow(RuleSyntaxError);
  });
  it("tool_2 execute fires on the impaired patient only", () => {
    const hi = executeRules(DEFAULT_RULES, extractFeatures(healthy.affected_motion), extractFeatures(healthy.unaffected_motion));
    const ii = executeRules(DEFAULT_RULES, extractFeatures(impaired.affected_motion), extractFeatures(impaired.unaffected_motion));
    for (const d of ["range_of_motion", "smoothness", "compensation"] as const) {
      expect(hi.scores[d]!).toBeGreaterThan(0.5);
      expect(ii.scores[d]!).toBeLessThan(0.5);
    }
  });
  it("tool_2 modify disables, re-weights, re-thresholds and adds rules", () => {
    let { text } = modifyRules(DEFAULT_RULES, { feature: "trunk_tilt_max", dimension: "compensation", action: "disable" });
    expect(text).toContain("off rule comp_trunk");
    ({ text } = modifyRules(text, { feature: "trunk_tilt_max", dimension: "compensation", action: "enable" }));
    expect(text).not.toContain("off rule comp_trunk");
    ({ text } = modifyRules(text, { feature: "velocity_peaks", dimension: "smoothness", action: "set_weight", weight: 2 }));
    expect(text).toContain("affected.velocity_peaks > 2.5 weight 2");
    ({ text } = modifyRules(text, { feature: "trunk_tilt_max", dimension: "compensation", action: "set_threshold", operator: ">", threshold: 12 }));
    expect(text).toContain("affected.trunk_tilt_max > 12");
    const added = modifyRules(text, { feature: "movement_time", dimension: "smoothness", action: "set_threshold", operator: ">", threshold: 1.4, relative: true });
    expect(added.text).toContain("affected.movement_time > 1.4 * unaffected.movement_time");
    expect(parseRules(added.text)).toHaveLength(8);
  });
});

describe("tool_3 compose/assign", () => {
  it("averages ML and rule scores and falls back to ML", () => {
    const h = composeHybrid(
      { range_of_motion: 0.2, smoothness: 0.8, compensation: 0.6 },
      { scores: { range_of_motion: 0.4, smoothness: null, compensation: 0.2 }, firings: [] },
    );
    expect(h).toEqual({ range_of_motion: 0.3, smoothness: 0.8, compensation: 0.4 });
    const q = assignQuality(h);
    expect(q.range_of_motion.label).toBe("impaired");
    expect(q.smoothness.label).toBe("normal");
    expect(q.smoothness.confidence).toBeCloseTo(0.6);
  });
});

describe("parsing", () => {
  it("extracts JSON from fenced model output", () => {
    expect(extractJson('Here:\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });
  it("round-trips motion CSV", () => {
    const m = DEMO_PATIENTS[0];
    const { affected_motion } = sessionMotions(m.exercise, m.side, m.imp, m.seed);
    const back = motionFromRows(parseCsv(motionToCsv(affected_motion)), affected_motion.side);
    expect(back.frames.length).toBe(affected_motion.frames.length);
    expect(back.fps).toBe(30);
    expect(extractFeatures(back).max_arm_elevation).toBeCloseTo(extractFeatures(affected_motion).max_arm_elevation, 1);
  });
  it("parses annotations", () => {
    expect(annotationsFromCsv("session_id,range_of_motion,smoothness,compensation\nT1,normal,impaired,1")[0]).toEqual({
      session_id: "T1",
      range_of_motion: "normal",
      smoothness: "impaired",
      compensation: "normal",
    });
  });
});
