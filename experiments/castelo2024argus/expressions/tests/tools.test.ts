import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { filterSessions } from "../server/sessions.ts";
import { buildTimeline, selectAtTimestamp } from "../server/temporal.ts";
import { segmentSession } from "../server/panorama.ts";
import { composeSpatial, matchGazePoint } from "../server/spatial.ts";
import { SessionStore, summarize } from "../server/recorder.ts";
import { renderFrame, sceneAt, poseAt } from "../server/simulator.ts";
import { extractJson } from "../server/model.ts";
import { filterPredictions, parseSteps } from "../shared/tools.ts";
import { project, pixelRay, rayPlaneY } from "../shared/geometry.ts";
import type { PerceptionEntry, Session } from "../shared/types.ts";

function entry(t: number, step: number, conf = 0.8): PerceptionEntry {
  return {
    frameSeq: Math.round(t * 2), t,
    objects: [{ label: "mug", confidence: conf, bbox: [0.4, 0.5, 0.1, 0.2] }, { label: "kettle", confidence: 0.3, bbox: [0.1, 0.3, 0.2, 0.3] }],
    actions: [{ verb: "pour", noun: "water", label: "pour water", confidence: 0.6 }],
    taskState: { currentStep: step, stepText: `s${step}`, completedSteps: [], status: "in_progress", error: null, confidence: 0.7 },
    latencyMs: { objects: 1, actions: 1, taskState: 1 }, errors: [],
  };
}

function fakeSession(): Session {
  const frames = Array.from({ length: 40 }, (_, i) => {
    const t = i / 2;
    const pose = poseAt(t + 20);
    return { i, t, pose, gaze: { pixel: [320, 200] as [number, number], origin: pose.position, direction: pixelRay(pose, 320, 200) } };
  });
  const s: Session = {
    id: "test-session", name: "Test", taskDescription: "Tea\n1. a\n2. b", startedAt: "2026-12-01T10:00:00.000Z",
    duration: 20, frameCount: 40, fps: 2, frames, perception: [entry(1, 1), entry(6, 1, 0.4), entry(11, 2)],
    perceptionCount: 0, objectLabels: [], actionLabels: [], maxStepReached: 0, errorCount: 0,
  };
  return Object.assign(s, summarize(s));
}

describe("P3 filterSessions", () => {
  const s = summarize(fakeSession());
  it("matches on text, duration, objects and actions", () => {
    expect(filterSessions([s], { text: "tea" })).toHaveLength(1);
    expect(filterSessions([s], { text: "coffee" })).toHaveLength(0);
    expect(filterSessions([s], { minDuration: 30 })).toHaveLength(0);
    expect(filterSessions([s], { objects: ["mug"], actions: ["pour water"] })).toHaveLength(1);
    expect(filterSessions([s], { objects: ["spoon"] })).toHaveLength(0);
    expect(filterSessions([s], { from: "2026-12-02" })).toHaveLength(0);
    expect(filterSessions([s], { to: "2026-12-01" })).toHaveLength(1);
    expect(filterSessions([s], { hasErrors: true })).toHaveLength(0);
  });
});

describe("P4 temporal tools", () => {
  const s = fakeSession();
  it("builds tracks per object, action and step", () => {
    const tl = buildTimeline(s);
    const mug = tl.find((t) => t.label === "mug")!;
    expect(mug.segments[0].start).toBe(1);
    expect(mug.segments[mug.segments.length - 1].end).toBe(20);
    expect(tl[0].group).toBe("step");
  });
  it("selects frame and predictions in effect at a timestamp", () => {
    const r = selectAtTimestamp(s, 7.2);
    expect(r.frameIndex).toBe(14);
    expect(r.predictions?.t).toBe(6);
    expect(selectAtTimestamp(s, 0.2).predictions).toBeNull();
  });
  it("filters predictions by confidence threshold", () => {
    const v = filterPredictions(entry(1, 1), 0.5)!;
    expect(v.objects.map((o) => o.label)).toEqual(["mug"]);
    expect(filterPredictions(entry(1, 1), 0.75)!.taskState).toBeNull();
  });
});

describe("P5 panorama segments", () => {
  const s = fakeSession();
  it("segments per step, by window and whole", () => {
    expect(segmentSession(s, "per_step").map((g) => [g.start, g.end])).toEqual([[0, 11], [11, 20]]);
    expect(segmentSession(s, "window")).toHaveLength(2);
    expect(segmentSession(s, "whole")).toHaveLength(1);
  });
});

describe("P6 spatial tools", () => {
  it("composes the world cloud, gaze points, objects and heatmap; matches a gaze point to a frame", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sx-"));
    const store = new SessionStore(dir);
    const s = fakeSession();
    fs.mkdirSync(store.dir(s.id), { recursive: true });
    store.save(s, s.frames.map(() => [{ p: [0, 0.85, 0.5], c: [1, 2, 3] }, { p: [0.005, 0.85, 0.5], c: [1, 2, 3] }]));
    const sp = composeSpatial(store, s);
    expect(sp.worldCloud.positions.length).toBe(3);
    expect(sp.gazePoints).toHaveLength(40);
    expect(sp.gazePoints[0].p[1]).toBeCloseTo(0.85, 2);
    expect(sp.objectPositions.length).toBeGreaterThan(0);
    expect(sp.gazeHeatmap.cells.reduce((a, c) => a + c.count, 0)).toBe(40);
    const m = matchGazePoint(s, sp.gazePoints[13].t);
    expect(m.frameIndex).toBe(13);
    expect(m.predictions?.t).toBe(6);
  });
});

describe("geometry and simulator", () => {
  it("unprojects what it projects", () => {
    const pose = poseAt(30);
    const p: [number, number, number] = [0.1, 0.85, 0.6];
    const pr = project(pose, p)!;
    const hit = rayPlaneY(pose.position, pixelRay(pose, pr.u, pr.v), 0.85)!;
    hit.forEach((v, k) => expect(v).toBeCloseTo(p[k], 3));
  });
  it("renders a frame with pose, gaze and depth", async () => {
    const { png, meta } = await renderFrame(40);
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(meta.depthPoints.length).toBeGreaterThan(50);
    expect(sceneAt(40).visible.kettle).toBe(true);
  });
});

describe("model output handling", () => {
  it("parses numbered steps", () => {
    expect(parseSteps("Tea\n1. boil\n2) pour\nnote")).toEqual(["boil", "pour"]);
  });
  it("extracts JSON from text", () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
