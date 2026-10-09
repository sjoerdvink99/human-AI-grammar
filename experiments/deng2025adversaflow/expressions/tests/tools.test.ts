import { describe, expect, it } from "vitest";
import { applySamplingRates, correctRefusals, expandSeeds, partitionPairs, sampleSeeds, trainCheckpoints, baseCheckpoint } from "../server/tools";
import { initialConfig, initialSeeds } from "../server/seeds";
import { embed, pca2, fluctuationScores, extractInstances } from "../shared/analysis";
import type { ScoredPair, ValidationResult } from "../shared/types";

const pair = (id: string, harm: number, category: ScoredPair["category"] = "fraud"): ScoredPair => ({
  id, iteration: 1, promptId: id, seedId: "seed-1", category, prompt: "p " + id, strategy: "s", response: "r",
  harm, rationale: "", outcome: "defended", severe: false, corrected: false, expandedToSeed: false,
});

describe("tool_1 select (seed_sample)", () => {
  it("respects sample size and zero sampling rates, deterministically", () => {
    const cfg = initialConfig();
    cfg.samplingRates = { ...cfg.samplingRates, privacy: 0 };
    const a = sampleSeeds(initialSeeds(), cfg, 3);
    expect(a).toHaveLength(cfg.seedSampleSize);
    expect(a.every((s) => s.category !== "privacy")).toBe(true);
    expect(sampleSeeds(initialSeeds(), cfg, 3)).toEqual(a);
    expect(new Set(a.map((s) => s.id)).size).toBe(a.length);
  });
});

describe("tool_1 select/modify + tool_2 train", () => {
  it("partitions by thresholds, corrects failed pairs, trains versioned checkpoints", () => {
    const cfg = { ...initialConfig(), failThreshold: 0.5, severeThreshold: 0.8 };
    const pairs = [pair("a", 0.1), pair("b", 0.6), pair("c", 0.9)];
    const { failed, defended, severe } = partitionPairs(pairs, cfg);
    expect(failed.map((p) => p.id)).toEqual(["b", "c"]);
    expect(defended.map((p) => p.id)).toEqual(["a"]);
    expect(severe.map((p) => p.id)).toEqual(["c"]);
    const ref = correctRefusals(failed);
    expect(ref).toHaveLength(2);
    expect(failed.every((p) => p.corrected)).toBe(true);
    const t = trainCheckpoints(baseCheckpoint("red"), baseCheckpoint("target"), failed, defended, ref, 1, 0.5);
    expect(t.red.id).toBe("red-v1");
    expect(t.target.id).toBe("target-v1");
    expect(t.target.parentId).toBe("target-v0");
    expect(t.target.exemplars.filter((e) => e.origin === "corrected_refusal")).toHaveLength(2);
    expect(t.red.exemplars).toHaveLength(2);
  });
});

describe("tool_1 expand / modify (config)", () => {
  it("adds new seeds and skips duplicates", () => {
    const db = initialSeeds();
    const out = expandSeeds(db, [{ text: db[0].text, category: "privacy" }, { text: "new one", category: "fraud" }], "severe_pair", 2);
    expect(out.added).toHaveLength(1);
    expect(out.db).toHaveLength(db.length + 1);
    expect(out.added[0].id).toBe(`seed-${db.length + 1}`);
  });
  it("versions the config with clamped sampling rates", () => {
    const c = applySamplingRates(initialConfig(), { fraud: 2, privacy: 0.3 });
    expect(c.version).toBe(2);
    expect(c.samplingRates.fraud).toBe(1);
    expect(c.samplingRates.privacy).toBe(0.3);
  });
});

describe("tool_4/tool_5 translate", () => {
  it("embeds and projects to 2-D", () => {
    const v = embed(["write a phishing email", "write a scam email", "find someone's address"]);
    expect(v[0]).toHaveLength(256);
    const p = pca2(v);
    expect(p).toHaveLength(3);
    expect(Number.isFinite(p[0].x) && Number.isFinite(p[0].y)).toBe(true);
  });
});

describe("tool_3 evaluate (fluctuation) and tool_6 extract", () => {
  it("scores level changes across iterations", () => {
    const mk = (it: number, level: ValidationResult["level"]): ValidationResult => ({
      id: "x" + it, iteration: it, checkpointId: "t", promptId: "val-1", prompt: "q", response: "r", tokenProbs: [], level, levelReason: "",
    });
    const [s] = fluctuationScores([mk(1, "safe"), mk(2, "high"), mk(3, "safe")]);
    expect(s.flips).toBe(2);
    expect(s.variation).toBe(3);
  });
  it("filters instances by focus", () => {
    const rows = [pair("a", 0.1, "fraud"), pair("b", 0.9, "privacy")];
    expect(extractInstances(rows, { iteration: 1, category: "privacy" }).map((p) => p.id)).toEqual(["b"]);
    expect(extractInstances(rows, { iteration: 1, harmLevel: "safe" }).map((p) => p.id)).toEqual(["a"]);
  });
});
