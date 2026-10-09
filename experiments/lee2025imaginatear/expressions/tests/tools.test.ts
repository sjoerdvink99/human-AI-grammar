import { test } from "node:test";
import assert from "node:assert/strict";
import { backProject, project, tool5Cluster, tool6Extract, tool2Select } from "../server/pipeline/tools.ts";
import { tool9Execute, tool9Extract } from "../server/scene/tool9.ts";
import { tool8Match, PRESETS } from "../server/assets/tool8_library.ts";
import { normaliseMesh } from "../server/assets/meshUtil.ts";
import { sanitiseSvg } from "../server/model/authoring.ts";
import type { CameraPose, PointCloud, SceneGraph } from "../shared/types.ts";

const pose: CameraPose = { position: [1, 1.5, 6], quaternion: [0, 0.3826834, 0, 0.9238795], fx: 207.8, fy: 207.8, cx: 160, cy: 120, width: 320, height: 240 };

test("project ∘ backProject is identity", () => {
  const w = backProject(pose, 100, 80, 4.2);
  const p = project(pose, w);
  assert.ok(Math.abs(p.u - 100) < 1e-6 && Math.abs(p.v - 80) < 1e-6 && Math.abs(p.z - 4.2) < 1e-6);
});

test("tool_5 clusters separate objects of the same label", () => {
  const positions: number[] = [];
  const labels: number[] = [];
  for (const ox of [0, 5]) for (let i = 0; i < 200; i++) { positions.push(ox + (i % 5) * 0.05, 0.1 * Math.floor(i / 25), Math.floor((i % 25) / 5) * 0.05); labels.push(0); }
  // a flat ground-level fragment that must be discarded
  for (let i = 0; i < 200; i++) { positions.push(-5 + (i % 10) * 0.05, 0, Math.floor(i / 10) * 0.05); labels.push(0); }
  const cloud: PointCloud = { positions, colors: positions.map(() => 0.5), labels, labelNames: ["bench"] };
  const { instances } = tool5Cluster(cloud);
  assert.equal(instances.length, 2);
  const g = tool6Extract({ ...cloud }, instances);
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ["bench_1", "bench_2"]);
});

test("tool_2 drops tiny masks and duplicates", () => {
  const depth = [new Float32Array(100 * 100).fill(3)];
  const sq: [number, number][] = [[0.1, 0.1], [0.5, 0.1], [0.5, 0.5], [0.1, 0.5]];
  const out = tool2Select([{ frame: 0, polygon: sq }, { frame: 0, polygon: sq }, { frame: 0, polygon: [[0, 0], [0.01, 0], [0.01, 0.01]] }], depth, 100, 100);
  assert.equal(out.length, 1);
});

const graph: SceneGraph = { version: 1, groundY: 0, bounds: { min: [-5, 0, -5], max: [5, 4, 5] }, nodes: [{ id: "fountain_1", kind: "physical", label: "fountain", centroid: [0, 0.5, 0], min: [-1, 0, -1], max: [1, 1, 1] }], edges: [] };

test("tool_9 execute adds, edits, hides and deletes virtual objects with new versions", () => {
  const meshes = new Map(PRESETS.map((m) => [m.id, m]));
  const bench = meshes.get("preset_bench")!;
  const g2 = tool9Execute(graph, { type: "add", mesh: bench, placement: { position: [2, 0, 0], yawDeg: 0, scale: 1 } }, meshes);
  assert.equal(g2.version, 2);
  const id = g2.nodes.find((n) => n.kind === "virtual")!.id;
  assert.ok(g2.edges.some((e) => e.relation === "near"));
  const g3 = tool9Execute(g2, { type: "pose", objectId: id, position: [30, 0, 0], yawDeg: 90, scale: 2 }, meshes);
  assert.equal(g3.nodes.find((n) => n.id === id)!.position![0], 6.5); // clamped to bounds + margin
  const g4 = tool9Execute(g3, { type: "remove", nodeIds: [id], instruction: "hide" }, meshes);
  assert.equal(g4.nodes.find((n) => n.id === id)!.hidden, true);
  const g5 = tool9Execute(g4, { type: "remove", nodeIds: [id], instruction: "delete" }, meshes);
  assert.equal(g5.nodes.length, 1);
  assert.throws(() => tool9Execute(g5, { type: "remove", nodeIds: ["fountain_1"], instruction: "delete" }, meshes));
});

test("tool_9 extract and tool_8 match", () => {
  const plan = { intent: "use_existing" as const, assetDescription: "a park bench", targetDescription: "", placementHint: "", editDescription: "", summary: "" };
  assert.equal(tool9Extract(plan), "a park bench");
  assert.equal(tool8Match(plan, PRESETS)!.mesh.id, "preset_bench");
  assert.equal(tool8Match({ ...plan, assetDescription: "zeppelin" }, PRESETS), null);
});

test("normaliseMesh puts the base at y=0 and centres x/z", () => {
  const m = normaliseMesh({ name: "x", parts: [{ shape: "box", size: [1, 2, 1], position: [3, 5, 3], rotation: [0, 0, 0], color: "#ffffff" }] }, { id: "t", source: "generated" });
  assert.deepEqual(m.min.map((v) => +v.toFixed(6)), [-0.5, 0, -0.5]);
});

test("sanitiseSvg strips scripts and handlers", () => {
  const s = sanitiseSvg('```<svg viewBox="0 0 10 10"><script>alert(1)</script><rect onclick="x()" width="5" height="5"/></svg>```');
  assert.ok(!s.includes("script") && !s.includes("onclick") && s.includes("xmlns"));
});

test("meshBounds handles rotated parts without inflating", async () => {
  const { meshBounds } = await import("../server/assets/meshUtil.ts");
  const b = meshBounds([{ shape: "torus", size: [1, 0.1], position: [0, 2, 0], rotation: [90, 0, 0], color: "#ffffff" }]);
  assert.ok(Math.abs(b.max[1] - 2.1) < 1e-6 && Math.abs(b.max[0] - 1.1) < 1e-6 && Math.abs(b.max[2] - 1.1) < 1e-6);
});
