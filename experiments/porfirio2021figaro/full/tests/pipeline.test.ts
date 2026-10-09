import { describe, expect, it } from "vitest";
import type { Layout, SceneRecording, SpeechLabel, TrackedPose, Transcript } from "../shared/types.ts";
import { trackFigurines } from "../src/tools/vision.ts";
import { MARKERS, FIGURINE_RADIUS, HEADING_OFFSET, HEADING_RADIUS, type RGB } from "../src/tools/markers.ts";
import { recognizeGestures } from "../src/tools/gestures.ts";
import { applySpeechLabels, composeScene, selectUndefinedUtterances } from "../src/tools/recording.ts";
import { abstractTrace, formatTrace, synthesizeProgram } from "../src/tools/synthesis.ts";
import { compileProgram } from "../src/tools/compile.ts";
import { RobotRuntime } from "../src/tools/robot.ts";
import { validateLabels } from "../server/classify.ts";

const layout: Layout = {
  width: 600,
  height: 400,
  items: [
    { id: "a", name: "entrance", kind: "region", x: 0, y: 0, w: 200, h: 400 },
    { id: "b", name: "desk", kind: "region", x: 400, y: 0, w: 200, h: 400 },
  ],
};

function disc(data: Uint8ClampedArray, w: number, cx: number, cy: number, r: number, c: RGB) {
  for (let y = Math.floor(cy - r); y <= cy + r; y++)
    for (let x = Math.floor(cx - r); x <= cx + r; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) {
        const i = (y * w + x) * 4;
        data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
      }
}

describe("tool_2 extract (vision)", () => {
  it("finds figurine position and heading from colour markers", () => {
    const w = 300, h = 200;
    const data = new Uint8ClampedArray(w * h * 4).fill(30);
    disc(data, w, 100, 80, FIGURINE_RADIUS, MARKERS.human.body);
    disc(data, w, 100, 80 + HEADING_OFFSET, HEADING_RADIUS, MARKERS.human.heading); // facing down (+y)
    const poses = trackFigurines({ data, width: w, height: h }, 0, 1);
    expect(poses).toHaveLength(1);
    expect(poses[0].figurine).toBe("human");
    expect(Math.abs(poses[0].x - 100)).toBeLessThan(2);
    expect(Math.abs(poses[0].y - 80)).toBeLessThan(3);
    expect(poses[0].theta).toBeCloseTo(Math.PI / 2, 1);
  });
});

describe("tool_1 assign (gestures)", () => {
  it("recognises tap, hold, point and stick shakes", () => {
    const g = recognizeGestures([
      { t: 0, figurine: "human", button: "A", pressed: true, stickX: 0, stickY: 0 },
      { t: 200, figurine: "human", button: "A", pressed: false, stickX: 0, stickY: 0 },
      { t: 1000, figurine: "robot", button: "A", pressed: true, stickX: 0, stickY: 0 },
      { t: 1800, figurine: "robot", button: "A", pressed: false, stickX: 0, stickY: 0 },
      { t: 2000, figurine: "robot", button: "B", pressed: true, stickX: 0, stickY: 0 },
      { t: 2100, figurine: "robot", button: "B", pressed: false, stickX: 0, stickY: 0 },
      { t: 3000, figurine: "human", button: null, pressed: false, stickX: 0, stickY: 0.9 },
      { t: 3200, figurine: "human", button: null, pressed: false, stickX: 0, stickY: -0.9 },
      { t: 3400, figurine: "human", button: null, pressed: false, stickX: 0, stickY: 0.9 },
    ]);
    expect(g.map((x) => `${x.figurine}:${x.gesture}`)).toEqual(["human:wave", "robot:beckon", "robot:point", "human:nod"]);
  });
});

// A greeting scene: human walks to entrance, says hi, robot says hello and waves, then approaches.
function greetingScene(id: string, humanLine = "hi there"): { scene: SceneRecording; labels: SpeechLabel[] } {
  const tracked: TrackedPose[] = [
    { t: 0, figurine: "human", x: 300, y: 200, theta: 0 },
    { t: 0, figurine: "robot", x: 500, y: 200, theta: Math.PI },
    { t: 500, figurine: "human", x: 100, y: 200, theta: Math.PI },
    { t: 3000, figurine: "robot", x: 300, y: 200, theta: Math.PI },
    { t: 3500, figurine: "robot", x: 170, y: 200, theta: Math.PI },
  ];
  const transcripts: Transcript[] = [
    { utteranceId: `${id}-u1`, t: 1000, speaker: "human", text: humanLine },
    { utteranceId: `${id}-u2`, t: 1500, speaker: "robot", text: "Hello, welcome!" },
  ];
  const labels: SpeechLabel[] = [
    { utteranceId: `${id}-u1`, category: "greeting", confidence: 0.95, needsReview: false, source: "model" },
    { utteranceId: `${id}-u2`, category: "greeting", confidence: 0.9, needsReview: false, source: "model" },
  ];
  const scene = composeScene({
    sceneId: id, name: id, durationMs: 4000, layout, trackedMotions: tracked,
    gestureLabels: [{ t: 2000, figurine: "robot", gesture: "wave" }], transcripts, speechLabels: labels,
  });
  return { scene, labels };
}

describe("tool_1 compose / select / modify", () => {
  it("composes a time-ordered table with region and proximity events", () => {
    const { scene } = greetingScene("s1");
    expect(scene.rows.map((r) => `${r.actor}:${r.event}:${r.value}`)).toEqual([
      "robot:start:human@- robot@desk",
      "human:enter:entrance",
      "human:speech:hi there",
      "robot:speech:Hello, welcome!",
      "robot:gesture:wave",
      "robot:enter:entrance",
      "robot:approach:human",
    ]);
  });
  it("selects flagged utterances and writes human labels into a new version", () => {
    const { scene, labels } = greetingScene("s1", "yo");
    const flagged = labels.map((l, i) => (i === 0 ? { ...l, category: "unknown", needsReview: true } : l));
    expect(selectUndefinedUtterances(flagged)).toEqual(["s1-u1"]);
    const v2 = applySpeechLabels(scene, [{ ...flagged[0], category: "greeting", needsReview: false, source: "human" }]);
    expect(v2.version).toBe(2);
    expect(v2.rows.find((r) => r.utteranceId === "s1-u1")?.speechLabel).toBe("greeting");
  });
});

describe("tool_4 translate + compose (synthesis)", () => {
  it("abstracts a scene into trigger/condition/behaviour steps", () => {
    const trace = abstractTrace(greetingScene("s1").scene);
    expect(trace.steps).toHaveLength(1);
    expect(trace.steps[0].trigger).toEqual({ kind: "speech", category: "greeting" });
    expect(trace.steps[0].behaviors.map((b) => b.kind)).toEqual(["say", "gesture", "approach"]);
    expect(formatTrace(trace)).toContain("on speech:greeting");
  });

  it("merges repeated demonstrations and extracts interrupts", () => {
    const t1 = abstractTrace(greetingScene("s1").scene);
    const t2 = abstractTrace(greetingScene("s2", "hello").scene);
    const stop = { trigger: { kind: "speech" as const, category: "request_stop" }, conditions: {}, behaviors: [{ kind: "say" as const, text: "Okay, stopping." }] };
    const help = { trigger: { kind: "speech" as const, category: "request_help" }, conditions: {}, behaviors: [{ kind: "say" as const, text: "Follow me." }, { kind: "moveTo" as const, region: "desk" }] };
    const t3 = { sceneId: "s3", sceneName: "s3", steps: [t1.steps[0], help, stop] };
    const t4 = { sceneId: "s4", sceneName: "s4", steps: [t1.steps[0], stop] };
    const { program } = synthesizeProgram([t1, t2, t3, t4]);
    expect(program.interrupts.map((i) => i.trigger)).toEqual([{ kind: "speech", category: "request_stop" }]);
    const greet = program.transitions.filter((t) => t.from === "idle");
    expect(greet).toHaveLength(1);
    expect(greet[0].support.sort()).toEqual(["s1", "s2", "s3", "s4"]);
    // after greeting, request_help is possible; the help branch returns to idle
    const after = program.transitions.filter((t) => t.from === greet[0].to);
    expect(after.map((t) => t.trigger)).toEqual([{ kind: "speech", category: "request_help" }]);
    expect(after[0].to).toBe("idle");
  });

  it("keeps distinguishing conditions when one trigger has different responses", () => {
    const mk = (id: string, region: string, text: string) => ({
      sceneId: id, sceneName: id,
      steps: [{ trigger: { kind: "speech" as const, category: "question" }, conditions: { humanRegion: region, robotRegion: "desk", near: false }, behaviors: [{ kind: "say" as const, text }] }],
    });
    const { program, warnings } = synthesizeProgram([mk("a", "entrance", "Welcome in"), mk("b", "desk", "How can I help?")]);
    const q = program.transitions.filter((t) => t.from === "idle");
    expect(q.map((t) => t.conditions)).toEqual([{ humanRegion: "entrance" }, { humanRegion: "desk" }]);
    expect(warnings).toEqual([]);
  });
});

describe("tool_1 translate (compile) + tool_5 execute", () => {
  it("compiles and runs a greeting on the simulated robot", async () => {
    const { program } = synthesizeProgram([abstractTrace(greetingScene("s1").scene)]);
    const compiled = compileProgram(program, layout);
    expect(compiled.listing).toContain("ON speech:greeting");
    const said: string[] = [];
    const rt = new RobotRuntime(compiled, {
      layout, robot: { x: 500, y: 200, theta: 0 }, human: { x: 100, y: 200, theta: 0 },
      speak: async (t) => { said.push(t); }, now: () => 0,
    });
    rt.start();
    rt.trigger("speech:greeting");
    await new Promise((r) => setTimeout(r, 1300)); // gesture duration
    for (let i = 0; i < 300 && rt.busy; i++) { rt.update(50); await Promise.resolve(); }
    await new Promise((r) => setTimeout(r, 0));
    expect(said).toEqual(["Hello, welcome!"]);
    expect(Math.hypot(rt.robot.x - 100, rt.robot.y - 200)).toBeLessThan(80);
    expect(rt.state).toBe("idle");
    expect(rt.motions.length).toBeGreaterThan(1);
  });
});

describe("model assign output validation", () => {
  const cats = [{ name: "greeting", description: "" }, { name: "farewell", description: "" }];
  const trs: Transcript[] = [
    { utteranceId: "1", t: 0, speaker: "human", text: "hi" },
    { utteranceId: "2", t: 0, speaker: "human", text: "where is the toilet" },
    { utteranceId: "3", t: 0, speaker: "human", text: "bye?" },
  ];
  it("forces labels into the category set and flags low confidence", () => {
    const out = validateLabels({ labels: [
      { id: "1", category: "Greeting", confidence: 0.9 },
      { id: "2", category: "ask_directions", confidence: 0.8 },
      { id: "3", category: "farewell", confidence: 0.4 },
    ] }, trs, cats);
    expect(out.map((l) => [l.category, l.needsReview])).toEqual([["greeting", false], ["unknown", true], ["farewell", true]]);
  });
});
