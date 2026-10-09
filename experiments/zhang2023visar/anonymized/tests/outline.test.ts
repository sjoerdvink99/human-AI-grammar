import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addSiblingsAfter,
  composeDraft,
  composeOutline,
  extractRelated,
  matchNodeToSpan,
  matchSpanToNode,
  replaceSpan,
  sectionIdOf,
  updateNode,
} from "../shared/outline";
import { cleanList } from "../server/prompts";

const outline = composeOutline(
  "Remote work",
  [
    { idea: "Productivity effects", points: ["Fewer interruptions", "Longer commutes removed"] },
    { idea: "Team culture", points: ["Onboarding is harder"] },
  ],
  { "Productivity effects": ["Fewer interruptions", "Longer commutes removed"], "Team culture": ["Onboarding is harder"] },
);
const [prod, culture] = outline.children;

test("P1 compose builds a three-level tree with only chosen points", () => {
  assert.equal(outline.text, "Remote work");
  assert.equal(outline.children.length, 2);
  assert.equal(prod.children.length, 2);
});

test("P4 composeDraft orders sections by outline and keeps previous text", () => {
  const d1 = composeDraft(outline, [], [{ nodeId: culture.id, text: "C" }, { nodeId: prod.id, text: "P" }]);
  assert.deepEqual(d1.map((s) => s.text), ["P", "C"]);
  const d2 = composeDraft(outline, d1, [{ nodeId: culture.id, text: "C2" }]);
  assert.deepEqual(d2.map((s) => s.text), ["P", "C2"]);
});

test("P9 siblings are inserted after the node; section lookup", () => {
  const { outline: o, ids } = addSiblingsAfter(outline, prod.id, ["Costs"]);
  assert.equal(o.children[1].id, ids[0]);
  assert.equal(sectionIdOf(o, prod.children[0].id), prod.id);
});

test("P10 extract related: children, siblings, parent", () => {
  const rel = extractRelated(outline, prod.id);
  assert.deepEqual(rel.map((r) => r.relation), ["child", "child", "sibling"]);
  const relPoint = extractRelated(outline, prod.children[0].id);
  assert.equal(relPoint[0].relation, "parent");
});

test("P15/P16 match spans and nodes", () => {
  const draft = composeDraft(outline, [], [
    { nodeId: prod.id, text: "Working from home means fewer interruptions during the day. Nobody misses long commutes." },
  ]);
  const ref = matchSpanToNode(outline, { nodeId: prod.id, start: 0, end: 10, text: "fewer interruptions during the day" });
  assert.equal(ref?.nodeId, prod.children[0].id);
  const span = matchNodeToSpan(outline, draft, { nodeId: prod.children[1].id, text: "Longer commutes removed" });
  assert.equal(span?.text, "Nobody misses long commutes.");
});

test("P8/P14 replaceSpan and P3 updateNode", () => {
  const draft = [{ nodeId: "a", heading: "h", text: "hello world" }];
  assert.equal(replaceSpan(draft, { nodeId: "a", start: 6, end: 11, text: "world" }, "there")[0].text, "hello there");
  const o2 = updateNode(outline, culture.id, () => null);
  assert.equal(o2.children.length, 1);
});

test("generative output validation", () => {
  assert.deepEqual(cleanList(["- a", "A", " b ", ""]), ["a", "b"]);
  assert.throws(() => cleanList([]));
});
