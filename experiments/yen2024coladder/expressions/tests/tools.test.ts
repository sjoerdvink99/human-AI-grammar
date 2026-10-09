import { test } from "node:test";
import assert from "node:assert/strict";
import {
  composeMappings, correspondencesToHighlights, extractChanges, makeNode, translateTreeToPrompt,
  updateTreeAfterCodeEdit, walk,
} from "../shared/tools.ts";
import type { PromptTree } from "../shared/types.ts";

function tree(): PromptTree {
  const a = makeNode("Load data"); a.id = "a";
  const b = makeNode("Plot temperature"); b.id = "b";
  return { root: { id: "root", text: "", children: [a, b], lines: [], origin: "human", status: "synced" } };
}
const code = "import pandas as pd\nx = df\n# plot\nplt.plot(x)\n";

test("translate includes task, steps and conventions", () => {
  const p = translateTreeToPrompt("Explore", tree(), null);
  assert.match(p, /Explore/); assert.match(p, /1\. Load data/); assert.match(p, /2\. Plot temperature/);
});

test("compose attaches lines and adds inferred steps", () => {
  const t = composeMappings(tree(), [
    { step: "imports", startLine: 1, endLine: 1, nodeId: null, parentId: null },
    { step: "load", startLine: 2, endLine: 2, nodeId: "a", parentId: null },
    { step: "plot", startLine: 3, endLine: 99, nodeId: "b", parentId: null },
  ], 5);
  assert.equal(t.root.children[0].origin, "model-inferred");
  assert.deepEqual(t.root.children.find((n) => n.id === "b")!.lines, [{ start: 3, end: 5 }]);
});

test("code edit shifts ranges, flags touched nodes, adds manual-edit node", () => {
  let t = composeMappings(tree(), [
    { step: "load", startLine: 2, endLine: 2, nodeId: "a", parentId: null },
    { step: "plot", startLine: 3, endLine: 4, nodeId: "b", parentId: null },
  ], 5);
  const newCode = "import pandas as pd\nimport numpy as np\nx = df\n# plot\nplt.plot(x, lw=2)\n";
  t = updateTreeAfterCodeEdit(t, code, newCode, true);
  const byId: Record<string, any> = {};
  walk(t, (n) => (byId[n.id] = n));
  assert.deepEqual(byId.a.lines, [{ start: 3, end: 3 }]);
  assert.equal(byId.a.status, "synced");
  assert.equal(byId.b.status, "code-changed");
  assert.ok(t.root.children.some((n) => n.origin === "code-edit"));
});

test("extract changes between versions", () => {
  const t1 = tree(); const t2 = structuredClone(t1);
  t2.root.children[1].text = "Plot temperature by city";
  t2.root.children.push(makeNode("Summarise"));
  const ch = extractChanges(t1, code, t2, code + "print(1)\n");
  assert.deepEqual(ch.map((c) => c.kind).sort(), ["code-hunk", "step-added", "step-edited"]);
});

test("highlights clamp to code", () => {
  const m = correspondencesToHighlights([{ startLine: 4, endLine: 40, explanation: "x" }], 5);
  assert.deepEqual([...m.keys()], [4, 5]);
});
