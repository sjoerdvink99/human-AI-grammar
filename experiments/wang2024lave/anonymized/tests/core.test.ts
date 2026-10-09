import { test } from "node:test";
import assert from "node:assert/strict";
import { extractJSON } from "../server/model.ts";
import { match, upsert } from "../server/vectorIndex.ts";

test("extractJSON reads fenced and bare JSON", () => {
  assert.deepEqual(extractJSON('Sure:\n```json\n{"a": [1, 2]}\n```'), { a: [1, 2] });
  assert.deepEqual(extractJSON('prefix {"b": "x"} suffix'), { b: "x" });
  assert.throws(() => extractJSON("no json here"));
});

test("vector index upsert replaces and match ranks by cosine", () => {
  let idx = upsert([], 1, [1, 0]);
  idx = upsert(idx, 2, [0, 1]);
  idx = upsert(idx, 1, [0.9, 0.1]);
  assert.equal(idx.length, 2);
  const r = match(idx, [0, 1]);
  assert.equal(r[0].id, 2);
  assert.ok(r[0].score > r[1].score);
});
