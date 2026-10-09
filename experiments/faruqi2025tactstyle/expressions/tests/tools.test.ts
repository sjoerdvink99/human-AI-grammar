import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { digitsToGrid, gridToDigits } from "../shared/grid.ts";
import { decode, decoderLoss, clampWeights } from "../shared/modifiedVae.ts";
import { normalizeMesh, subdivideMesh, displaceMesh, faceCount, NORMALIZED_SIZE_MM } from "../src/lib/mesh.ts";
import { segmentMesh, vertexMask } from "../src/lib/segment.ts";
import { parseJsonReply } from "../server/llm.ts";

test("heightfield digit format round-trips and validates", () => {
  const rows = Array.from({ length: 4 }, (_, y) => Array.from({ length: 4 }, (_, x) => String((x + y) % 10)).join(""));
  const g = digitsToGrid(rows, 4);
  assert.deepEqual(gridToDigits(g), rows);
  assert.throws(() => digitsToGrid(["0000", "0000", "0000", "0000"], 4), /flat/);
  assert.throws(() => digitsToGrid(["01", "10"], 4), /rows/);
  assert.throws(() => digitsToGrid(["01a3", "0123", "0123", "0123"], 4), /digits/);
});

test("decoder: identity-like weights reproduce luminance", () => {
  const lum = { size: 32, data: Array.from({ length: 1024 }, (_, i) => (i % 32) / 31) };
  const p = clampWeights({ w_lum: 1, w_edge: 0, w_local: 0, blur_radius: 0, contrast: 1, bias: 0, gamma: 1 });
  assert.ok(decoderLoss([{ texture: lum, height: lum }], p) < 1e-6);
  assert.equal(decode(lum, p).size, 32);
  assert.throws(() => clampWeights({ w_lum: "x" }));
});

test("normalize, subdivide, displace keep topology and scale", () => {
  const n = normalizeMesh(new THREE.BoxGeometry(2, 1, 1));
  n.computeBoundingBox();
  const s = new THREE.Vector3(); n.boundingBox!.getSize(s);
  assert.ok(Math.abs(Math.max(s.x, s.y, s.z) - NORMALIZED_SIZE_MM) < 1e-3);
  assert.equal(faceCount(n), 12);
  const p = subdivideMesh(n, 3000);
  assert.ok(faceCount(p) >= 3000);
  const hf = { size: 4, data: Array(16).fill(1) };
  const d = displaceMesh(p, hf, 2);
  assert.equal(d.attributes.position.count, p.attributes.position.count);
  d.computeBoundingBox(); const s2 = new THREE.Vector3(); d.boundingBox!.getSize(s2);
  assert.ok(s2.x > s.x + 1, "uniform heightfield inflates the mesh");
});

test("segmentation finds the six faces of a cube and masks are fractional on borders", () => {
  const p = subdivideMesh(normalizeMesh(new THREE.BoxGeometry(1, 1, 1)), 2000);
  const seg = segmentMesh(p);
  assert.equal(seg.segments.length, 6);
  const m = vertexMask(p, seg, 0);
  assert.ok(m.some((v) => v === 1) && m.some((v) => v > 0 && v < 1));
});

test("parseJsonReply tolerates fences and prose", () => {
  assert.deepEqual(parseJsonReply('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonReply('ok {"b":[1,2]} done'), { b: [1, 2] });
});
