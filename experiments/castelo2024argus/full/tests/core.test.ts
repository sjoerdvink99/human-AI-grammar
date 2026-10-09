import { describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "systemx-test-"));
const { HeadsetSimulator } = await import("../server/src/sim/simulator.ts");
const { setMock } = await import("../server/src/model/provider.ts");
const { InferencePipeline } = await import("../server/src/pipeline.ts");
const { Recorder } = await import("../server/src/recorder.ts");
const { listSessions, filterSessions, loadSession } = await import("../server/src/store.ts");
const { frameAt, predictionsAt, filterByConfidence } = await import("../web/src/offline/sessionUtils.ts");
const { composeSpatial, matchGazePoint } = await import("../web/src/offline/spatial/spatialCompose.ts");

setMock((call) => {
  if (call.role === "model_1")
    return { objects: [{ label: "mug", confidence: 0.9, box: [100, 100, 200, 200] }, { label: "unicorn", confidence: 0.99, box: [0, 0, 10, 10] }, { label: "spoon", confidence: 1.7, box: [0.1, 0.1, 0.2, 0.2] }] };
  if (call.role === "model_2") return { actions: [{ action: "Pour Water Into The Dripper Very Slowly Now", confidence: 0.3 }, { action: "idle", confidence: 0.6 }] };
  return { step: 9, stepConfidences: [2, 2, 0, 0, 0, 0], errorDetected: false, errorMessage: "", reasoning: "ok" };
});

describe("process 1: sensor stream + model chain", () => {
  it("simulator emits sensor samples with frame, depth, gaze", () => {
    const sim = new HeadsetSimulator(3, "none");
    const { sample, png } = sim.tick(200);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(sample.depth.length).toBeGreaterThan(100);
    expect(sample.gaze.direction).toHaveLength(3);
  });

  it("validates model outputs where they are produced", async () => {
    const sim = new HeadsetSimulator(3, "none");
    const clip = [0, 1, 2].map(() => sim.tick(200));
    const r = await new InferencePipeline(sim.task).run(clip);
    expect(r.failures).toEqual([]);
    expect(r.objects.map((o) => o.label)).toEqual(["mug", "spoon"]); // unknown class dropped
    expect(r.objects[1].confidence).toBe(1); // clamped
    expect(r.objects[0].bbox[0]).toBeCloseTo(100 / 640, 3); // normalised
    expect(r.actions[0].action).toBe("idle"); // sorted by confidence
    expect(r.actions[1].action.split(" ").length).toBeLessThanOrEqual(6);
    expect(r.taskState.step).toBe(5); // clamped to range
    expect(r.taskState.stepConfidences.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 2);
  });
});

describe("process 2-6: record, find, inspect", () => {
  it("records, stores, filters and inspects a session", async () => {
    const sim = new HeadsetSimulator(5, "skip_coffee");
    const pipe = new InferencePipeline(sim.task);
    const rec = new Recorder();
    rec.start(0);
    const buf = [];
    for (let i = 0; i < 30; i++) {
      const s = sim.tick(200);
      s.sample.frameId = String(s.sample.t);
      buf.push(s);
      rec.appendSample(s.sample, s.png);
      if (i % 10 === 9) rec.appendInference(await pipe.run(buf.slice(-3)));
    }
    const meta = rec.stop(sim.task, "test")!;
    expect(meta.frameCount).toBe(30);
    expect(meta.inferenceCount).toBe(3);
    expect(listSessions().map((s) => s.id)).toContain(meta.id);
    expect(filterSessions(listSessions(), { frameCount: [0, 10] })).toHaveLength(0);
    expect(filterSessions(listSessions(), { frameCount: [20, 40] })).toHaveLength(1);

    const session = loadSession(meta.id)!;
    expect(frameAt(session, 1010)!.t).toBe(1000);
    const p = predictionsAt(session, 4100)!;
    expect(p.t).toBeLessThanOrEqual(4100);
    expect(filterByConfidence(p, 0.95)!.objects.map((o) => o.label)).toEqual(["spoon"]);

    const spatial = composeSpatial(session);
    expect(spatial.worldCloud.length).toBeGreaterThan(50);
    expect(spatial.gazePoints.length).toBeGreaterThan(0);
    expect(spatial.worldCloud.some((c) => c.heat > 0)).toBe(true);
    const m = matchGazePoint(session, spatial.gazePoints[12]);
    expect(m.frame!.t).toBe(spatial.gazePoints[12].t);
  });
});
