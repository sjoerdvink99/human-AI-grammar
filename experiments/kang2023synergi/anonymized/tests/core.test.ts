import { test } from "node:test";
import assert from "node:assert/strict";
import { buildClusterTree, internalNodes, leafSnippetIds } from "../server/cluster.ts";
import { applyLabels, extractSnippets, filterSnippets, matchContexts, spanToQuery } from "../server/pipeline.ts";
import * as O from "../src/lib/outline.ts";
import type { CitationGraph, Exploration } from "../shared/types.ts";

test("spanToQuery strips stopwords and citation markers", () => {
  assert.equal(spanToQuery("The use of large language models [12] for qualitative coding (Smith et al., 2020)"), "large language models qualitative coding");
});

test("cluster tree covers every snippet exactly once and separates groups", () => {
  const ids = ["a", "b", "c", "d", "e", "f"];
  const v = [[1, 0], [0.9, 0.1], [1, 0.05], [0, 1], [0.1, 0.9], [0.05, 1]];
  const tree = buildClusterTree(ids, v);
  assert.deepEqual(leafSnippetIds(tree).sort(), ids);
  const groups = tree.children.map((c) => leafSnippetIds(c).sort().join(""));
  assert.deepEqual(groups.sort(), ["abc", "def"]);
  const labeled = applyLabels(tree, Object.fromEntries(internalNodes(tree).map((n) => [n.id, { label: "L" + n.id, summary: "" }])));
  assert.ok(labeled.children.every((c) => c.label?.startsWith("L")));
});

test("match + extract + filter produce deduped snippets with vectors", () => {
  const g: CitationGraph = {
    seedIds: ["S"],
    nodes: { S: { paperId: "S", title: "Seed", abstract: "The seed abstract sentence is long enough to be kept here. More." }, P: { paperId: "P", title: "P", abstract: "An abstract sentence that is long enough to keep. Second. Third." } },
    edges: [
      { citing: "S", cited: "P", contexts: ["P proposed a method for doing something quite interesting.", "P proposed a method for doing something quite interesting."] },
    ],
  };
  const ctx = matchContexts([g.nodes.S, g.nodes.P], g);
  const snippets = extractSnippets(ctx);
  assert.equal(snippets.length, 2); // one context for P (deduped) + abstract fallback for S
  const f = filterSnippets(snippets, [[0, 0], [1, 0]]);
  assert.equal(f.snippets.length, 1);
});

test("outline compose, modify, and paper extraction", () => {
  const x: Exploration = {
    id: "x", createdAt: 0, docId: "d", docTitle: "D", spans: [], seeds: [], scores: {}, themes: [],
    papers: { P: { paperId: "P", title: "Paper P" }, S: { paperId: "S", title: "Seed" } },
    snippets: { s1: { id: "s1", text: "t1", paperId: "P", sourcePaperId: "S", kind: "citation-context" } },
    tree: { id: "root", size: 1, children: [{ id: "c1", label: "Theme", size: 1, children: [{ id: "l1", snippetId: "s1", size: 1, children: [] }] }] },
  };
  let o = O.composeIntoOutline(O.emptyOutline(), [x.tree.children[0]], x);
  assert.equal(o.children[0].text, "Theme");
  assert.deepEqual(O.extractOutlinePapers(o).map((p) => p.paperId), ["P", "S"]);
  o = O.addHeading(o, o.id, "Second");
  const [h1, h2] = o.children;
  o = O.indent(o, h2.id);
  assert.equal(o.children.length, 1);
  assert.equal(o.children[0].children.at(-1)!.text, "Second");
  o = O.outdent(o, h2.id);
  assert.equal(o.children.length, 2);
  o = O.move(o, h2.id, -1);
  assert.equal(o.children[0].id, h2.id);
  o = O.reparent(o, h1.id, h2.id);
  assert.equal(o.children.length, 1);
  assert.equal(O.reparent(o, h2.id, h1.id), o); // cannot drop into own subtree
  o = O.removeNode(o, h1.id);
  assert.equal(O.extractOutlinePapers(o).length, 0);
});
