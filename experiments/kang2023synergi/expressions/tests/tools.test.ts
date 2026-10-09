import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLatexml } from "../server/arxiv.ts";
import { conceptsToVector, cosine, parseJson } from "../server/provider.ts";
import { extractCitationContexts, splitSentences } from "../server/tools/tool4_contexts.ts";
import { applyLabels, composeHierarchy, selectRelevant } from "../server/tools/tool5_threads.ts";
import { rankPapers } from "../server/tools/tool2_rank.ts";
import { extractReferences } from "../client/src/tool6.ts";
import { emptyOutline, indentNode, outdentNode, threadToOutline, appendChildren } from "../client/src/outline.ts";
import type { CitationContext } from "../shared/types.ts";

const HTML = `<html><body><h1 class="ltx_title ltx_title_document">A Paper</h1>
<section class="ltx_section"><h2 class="ltx_title">1 Intro</h2>
<div class="ltx_para"><p class="ltx_p">Retrieval of external documents helps large language models answer questions <cite class="ltx_cite">[<a href="#bib.bib1">1</a>]</cite>. Plain sentence without citation here. Long contexts are hard to use well <cite class="ltx_cite">(<a href="#bib.bib2">Liu et al., 2023</a>)</cite>.</p></div>
</section>
<section class="ltx_bibliography"><ul class="ltx_biblist">
<li id="bib.bib1" class="ltx_bibitem"><span class="ltx_tag ltx_tag_bibitem">[1]</span><span class="ltx_bibblock">A. Author.</span><span class="ltx_bibblock">Retrieval augmented generation.</span><span class="ltx_bibblock">arXiv:2005.11401, 2020.</span></li>
<li id="bib.bib2" class="ltx_bibitem"><span class="ltx_tag ltx_tag_bibitem">Liu et al. (2023)</span><span class="ltx_bibblock">N. Liu. 2023.</span><span class="ltx_bibblock">Lost in the middle.</span></li>
</ul></section></body></html>`;

test("parseLatexml extracts sections, cite segments and bibliography", () => {
  const p = parseLatexml(HTML, "1234.56789");
  assert.equal(p.title, "A Paper");
  assert.equal(p.sections[0].title, "1 Intro");
  const cites = p.sections[0].paragraphs[0].segments.filter((s) => s.kind === "cite");
  assert.equal(cites.length, 2);
  assert.equal(p.bibliography["bib.bib1"].arxivId, "2005.11401");
  assert.equal(p.bibliography["bib.bib2"].title, "Lost in the middle");
});

test("tool_4 extracts only citing sentences", () => {
  const p = parseLatexml(HTML, "1234.56789");
  const sents = splitSentences(p.sections[0].paragraphs[0].segments);
  assert.equal(sents.length, 3);
  const ctx = extractCitationContexts([p]);
  assert.equal(ctx.length, 2);
  assert.equal(ctx[1].cited[0].title, "Lost in the middle");
});

test("parseJson tolerates fences and prose", () => {
  assert.deepEqual(parseJson('Sure:\n```json\n[{"a":1}]\n```'), [{ a: 1 }]);
});

test("concept vectors: shared concepts are similar", () => {
  const a = conceptsToVector([["retrieval augmentation", 1], ["question answering", 0.5]]);
  const b = conceptsToVector([["retrieval augmentation", 0.9]]);
  const c = conceptsToVector([["image segmentation", 1]]);
  assert.ok(cosine(a, b) > 0.5);
  assert.ok(Math.abs(cosine(a, c)) < 0.3);
});

const vec = (k: string) => conceptsToVector([[k, 1]]);
const ctx = (id: string): CitationContext => ({
  id,
  sentence: id,
  section: "s",
  citingPaper: { id: "p", title: "P" },
  cited: [{ key: id, label: id, title: `Ref ${id}`, authors: "X" }],
});

test("tool_5 select + compose builds a hierarchy and labels attach", () => {
  const topics = ["alpha", "alpha", "alpha", "beta", "beta", "beta", "gamma", "gamma", "gamma", "alpha", "beta", "gamma"];
  const contexts = topics.map((t, i) => ctx(`${t}${i}`));
  const vecs = topics.map(vec);
  const { relevantContexts, relevantEmbeddings } = selectRelevant(contexts, vecs, [vec("alpha"), vec("beta"), vec("gamma")]);
  const tree = composeHierarchy(relevantContexts, relevantEmbeddings);
  assert.equal(tree.contextIds.length, 12);
  assert.ok(tree.children.length >= 3);
  for (const ch of tree.children) {
    const kinds = new Set(ch.contextIds.map((id) => id.replace(/\d+$/, "")));
    assert.equal(kinds.size, 1, "clusters are topic-pure");
  }
  const labeled = applyLabels(tree, [{ id: tree.children[0].id, label: "First", summary: "s" }]);
  assert.equal(labeled.children[0].label, "First");
});

test("tool_2 ranks seeds and their neighbours first", () => {
  const graph = {
    nodes: ["A", "B", "C", "D"].map((id) => ({ id, title: id, authors: "" })),
    edges: [
      { from: "A", to: "B" },
      { from: "C", to: "D" },
    ],
    seeds: ["A"],
  };
  const ranked = rankPapers(graph, new Map(), []);
  assert.deepEqual(ranked.slice(0, 2).map((r) => r.work.id).sort(), ["A", "B"]);
});

test("outline compose/modify and tool_6 reference extraction", () => {
  const contexts = Object.fromEntries(["a", "b", "c"].map((id) => [id, ctx(id)]));
  const thread = { id: "t1", label: "T", contextIds: ["a", "b", "c"], children: [{ id: "t2", label: "U", contextIds: ["b"], children: [] }] };
  let o = appendChildren(emptyOutline(), "root", [threadToOutline(thread)]);
  assert.deepEqual(o.children[0].contextIds, ["a", "c"]);
  let refs = extractReferences(o, contexts);
  assert.deepEqual(refs.map((r) => r.title), ["Ref a", "Ref c", "Ref b"]);
  o = appendChildren(o, "root", [{ id: "x", text: "x", contextIds: [], children: [] }]);
  o = indentNode(o, "x");
  assert.equal(o.children.length, 1);
  o = outdentNode(o, "x");
  assert.equal(o.children.length, 2);
  refs = extractReferences(o, contexts);
  assert.equal(refs.length, 3);
});
