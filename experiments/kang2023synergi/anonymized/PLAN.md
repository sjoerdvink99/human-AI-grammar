# PLAN — implementing "System X" from design.json

The design gives only structure: no goal, no descriptions, no representation
descriptions, opaque identifiers (r1…r20). The plan therefore fixes one concrete
interpretation that is consistent with every step and its typing, and records it
here (the skill asks for confirmation; per the experiment instructions I take my
own default and continue).

## Interpretation (inferred)

A **reading-driven literature exploration tool**. The user reads a text
(r1, a paper's abstract or any pasted passage), highlights spans (r2), picks which
highlights to explore (r3). The backend finds papers related to those spans,
builds a local citation graph, scores and retrieves papers, pulls the sentences in
which papers talk about each other (citation contexts), embeds and
hierarchically clusters those snippets, and has a model name the clusters
(r13). The user browses the cluster tree (r13, r15 → r16), selects clusters and
composes them into a personal outline (r17), edits that outline (loop), and
opens any paper from the outline in the reader (r1_2), where a new round of
highlighting begins.

Bibliographic data: Semantic Scholar Graph API (public, no key), cached on disk.

## Stack

Empty repo → minimal stack: Vite + React + TypeScript frontend, Express +
TypeScript (tsx) backend, one `npm run dev` command. No database: server-side
JSON disk cache for API responses; outline + explorations persisted in
`localStorage`.

Model provider: `server/model.ts › callModel()` — the single function every
model step goes through. It spawns `claude -p --output-format json --json-schema …`
with `CLAUDECODE` removed from the environment, and validates the result.

## Representations

| id | type (role medium) | contents | file / state |
|---|---|---|---|
| r1 | artifact language | the document being read: title + text (paper abstract/TLDR or pasted text); r1_1 initial, r1_2 opened from outline | `src/types.ts Document`, `App.tsx` state `doc`, history kept |
| r2 | selection language* | highlighted spans in r1 (text, offsets) | `Highlight[]`, `Reader.tsx` |
| r3 | selection language* | highlights the user ticks to explore | `selectedHighlightIds` in `App.tsx` |
| r4 | artifact record* | seed papers extracted/resolved from the spans | `Paper[]`, `server/pipeline.ts extractSeeds` |
| r5 | artifact graph | local citation graph around the seeds (nodes = papers, edges = cites, with contexts) | `CitationGraph`, `server/pipeline.ts buildGraph` |
| r6 | artifact numeric* | model relevance score per graph node (0–1) given r3 | `scoreNodes` |
| r7 | artifact record* | retrieved top-ranked paper records with metadata | `retrievePapers` |
| r8 | artifact language* | citation-context passages matched to retrieved papers | `matchContexts` |
| r9 | artifact record* | snippet records {id, text, paperId, citingPaperId, span} | `extractSnippets` |
| r10 | artifact numeric* | vector per snippet (model-produced theme-membership vector) | `embedSnippets` |
| r11 | artifact record* | snippets kept after filtering | `filterSnippets` |
| r12 | artifact numeric* | vectors of kept snippets | `filterSnippets` |
| r13 | artifact graph | hierarchical cluster tree of snippets; r13_1 unlabeled, r13_2 labeled | `ClusterNode`, `server/cluster.ts` |
| r14 | label language* | model-generated cluster labels | `labelClusters` |
| r15 | selection graph | one cluster node clicked in the tree | `focusedClusterId` |
| r16 | artifact record* | snippets + papers under the focused cluster | `ClusterDetail.tsx` |
| r17 | artifact graph | user's outline (tree of headings and snippet items) | `OutlineNode`, `Outline.tsx` |
| r18 | selection graph* | cluster nodes ticked for composing | `checkedClusterIds` |
| r19 | artifact record* | papers referenced by the outline | `extractOutlinePapers` (src/lib/outline.ts) |
| r20 | selection record | one paper chosen from r19 | click in `OutlinePapers` |

## Transformations

| process | step | implementation | file |
|---|---|---|---|
| P1 | human select r1→r2 | mouse-select text, "Highlight" | `src/components/Reader.tsx` |
| P2 | human select r2→r3 | checkboxes on highlights, "Explore selected" | `src/components/HighlightList.tsx` |
| P2 | tool_6 extract →r4 | S2 paper search per span | `server/pipeline.ts extractSeeds` |
| P2 | tool_1 execute →r5 | fetch references/citations (with contexts) per seed | `buildGraph` |
| P2 | model_1 translate →r6 | `callModel` scores node relevance to spans | `scoreNodes` |
| P2 | tool_2 execute →r7 | take top-N, fetch missing details (batch) | `retrievePapers` |
| P2 | tool_3 match →r8 | gather citation contexts touching each retrieved paper | `matchContexts` |
| P2 | tool_4 extract →r9 | split/dedupe into snippet records | `extractSnippets` |
| P2 | model_2 translate →r10 | `callModel` theme-vector per snippet | `embedSnippets` |
| P2 | tool_5 select →r11+r12 | drop empty/duplicate vectors, cap count | `filterSnippets` |
| P2 | tool_5 compose →r13_1 | agglomerative clustering (cosine, average link) | `server/cluster.ts` |
| P2 | model_3 generate~ →r14 | `callModel` names each cluster | `labelClusters` |
| P2 | tool_5 compose →r13_2 | attach labels to tree | `applyLabels` |
| P3 | human select →r15 | click cluster in tree | `src/components/ClusterTree.tsx` |
| P3 | tool_6 select →r16 | collect leaf snippets/papers of cluster | `src/lib/cluster.ts collectLeaves` |
| P4 | human select →r18* | checkboxes in tree | `ClusterTree.tsx` |
| P4 | human compose →r17_2 | "Add to outline" (+ drag a cluster onto outline) | `App.tsx addClustersToOutline` |
| P4 | tool_6 extract →r19 | papers referenced by outline | `src/lib/outline.ts` |
| P5 | human modify →r17_3 | rename/delete/move/indent/add heading in outline | `Outline.tsx` |
| P5 | tool_6 extract →r19 (loop) | recomputed on every outline change | `src/lib/outline.ts` |
| P6 | human select →r20 | click paper in outline paper list | `OutlinePapers.tsx` |
| P6 | tool_6 execute →r1_2 | `/api/paper/:id` loads paper into reader | `server/index.ts` |
| P6 | human select →r2_2 | highlight in new doc (same Reader) | `Reader.tsx` |

Note: the design uses `tool_6` for four different deterministic operations
(extract seeds, select cluster contents, extract outline papers, open paper); I
treat tool_6 as "the paper/library service" and implement each as a separate
function.

## Images

None in the design.

## Open choices and defaults taken

- Domain: scholarly literature via Semantic Scholar (default).
- Model: Claude Code CLI, `sonnet` model by default (env `MODEL`).
- Embeddings (model_2): no embedding API available → Claude gives each snippet a
  membership vector over ~10 themes it induces; swappable inside `callModel`'s caller.
- Persistence: localStorage (outline, explorations, documents); disk cache for S2.
- Layout: three columns — Reader | Exploration (cluster tree + detail) | Outline.
