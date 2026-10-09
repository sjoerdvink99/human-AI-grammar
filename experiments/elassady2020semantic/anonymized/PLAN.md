# PLAN — System X

The design has no goal, descriptions, representation descriptions, references or images. Every
identifier is opaque (`r1` … `r25`), so the plan below infers the contents from the roles, media,
actors and the order of the steps. Defaults were taken without waiting for confirmation, as instructed.

## Interpretation

A **concept-based document clustering workbench with an explainable surrogate model**:

1. A corpus of documents (`r1`) with numeric attributes (`r2`) is loaded.
2. Candidate key phrases are mined deterministically (`r3`), an LLM distils them into concepts (`r4`),
   and each concept is expanded into a per-document score vector (`r5`). The human tunes the concept
   weights (`r5_2`); the tool scores concept quality (`r6`).
3. Documents are projected to 2D (`r7`), clustered into a cluster hierarchy (`r8`), turned into a
   training set (`r9`), and a decision tree (`r10`) is trained to explain the clusters by concepts.
   Two views are rendered: the cluster map (`r11`) and the decision-tree view (`r12`).
4. Follow-up processes: explore the tree (P2), edit clusters by hand (P3), review tool suggestions
   where the tree and the clustering disagree (P4), re-lay-out the map by a numeric attribute (P5),
   retrain the tree with different settings (P6).

## Representations

| id | role · medium | inferred contents | type / file |
| --- | --- | --- | --- |
| r1 | artifact language* | documents (id, text) | `Doc[]` · `src/lib/types.ts` |
| r2 | artifact numeric* | numeric attributes per document (e.g. rating, price) | `Doc.attrs` |
| r3 | artifact language* | candidate key phrases mined from r1 (TF-IDF n-grams) | `Phrase[]` |
| r4 | artifact language* | concepts: name, description, keywords (LLM) | `Concept[]` |
| r5 | artifact numeric* | per-concept weight + doc × concept score matrix; r5_2 = human-tuned weights | `ConceptFeatures` |
| r6 | evaluation numeric* | per-concept quality: coverage, distinctiveness | `ConceptQuality[]` |
| r7 | artifact spatial* | 2D position per document; r7_2 = re-laid-out positions | `Point[]` |
| r8 | artifact graph | cluster hierarchy: root → clusters → documents | `ClusterTree` |
| r9 | artifact numeric* | training rows: concept features + cluster label | `TrainingSet` |
| r10 | artifact graph | decision tree explaining clusters by concepts | `DTNode` |
| r11 | artifact visual | cluster map (SVG scatter + hulls) | `ClusterMap.tsx` |
| r12 | artifact visual | decision-tree view (SVG) | `TreeView.tsx` |
| r13 | selection categorical | selected tree node | `selectedNodeId` |
| r14 | selection language* | documents reaching that node | `nodeDocs` |
| r15 | selection language | chosen document | `selectedDocId` |
| r16 | artifact language* | concept-keyword passages highlighted in that document | `Highlight[]` |
| r17 | selection language* | documents lasso/click-selected on the map | `mapSelection` |
| r18 | instruction categorical | edit op: move to cluster k / new cluster | `ClusterEditOp` |
| r19 | evaluation numeric* | per-document disagreement score (tree vs. cluster) | `number[]` |
| r20 | instruction record* | suggestions {doc, from, to, confidence} | `Suggestion[]` |
| r21 | instruction record | current suggestion | `Suggestion` |
| r22 | selection spatial | highlighted map region for the suggestion | map highlight |
| r23 | selection categorical | accept / reject | button |
| r24 | instruction categorical | layout x-axis: "concept similarity" or one r2 attribute | select menu |
| r25 | instruction categorical | tree max depth | select menu |

## Transformations

| process | step | code |
| --- | --- | --- |
| P1 | [tool_1 extract] r1 → r3 | `extractPhrases` · `src/lib/text.ts` |
| P1 | [model_1 extract] r3 (+r1 sample) → r4 | `POST /api/concepts` → `extractConcepts` · `server/concepts.ts`, `callModel` · `server/model.ts` |
| P1 | [tool_2 expand] r4 → r5 | `expandConcepts` · `src/lib/text.ts` |
| P1 | [human modify] r5 → r5_2 | weight sliders / toggles · `ConceptPanel.tsx` |
| P1 | [tool_1 evaluate] → r6 | `evaluateConcepts` · `src/lib/text.ts` |
| P1 | [tool_3 translate] → r7 | `projectDocs` (PCA) · `src/lib/layout.ts` |
| P1 | [tool_4 assign] → r8 | `assignClusters` (k-means++) · `src/lib/cluster.ts` |
| P1 | [tool_4 modify] → r9 | `buildTrainingSet` · `src/lib/cluster.ts` |
| P1 | [model_2 train] → r10 | `trainTree` (CART) · `src/lib/tree.ts` |
| P1 | [tool_4 translate] → r11, r12 | `ClusterMap.tsx`, `TreeView.tsx` |
| P2 | [human select] r12 → r13 | click a tree node |
| P2 | [tool_4 select] → r14 | `docsAtNode` · `src/lib/tree.ts` |
| P2 | [human select] → r15 | click a document in the list |
| P2 | [tool_4 extract] → r16 | `highlightConcepts` · `src/lib/text.ts` |
| P3 | [human select] → r17 | click / shift-click / brush on the map |
| P3 | [human specify] → r18 | "Move to…" menu |
| P3 | [tool_4 modify] r8 → r8 (loop) | `applyClusterEdit` · `src/lib/cluster.ts` |
| P4 | [tool_5 evaluate] → r19 | `disagreement` · `src/lib/suggest.ts` |
| P4 | [tool_5 assign] → r20 | `makeSuggestions` |
| P4 | [tool_5 select] → r21 + r22 | top suggestion + map highlight |
| P4 | [human select] → r23 | Accept / Reject |
| P4 | [tool_4 modify] r8 → r8 (loop) | `applyClusterEdit` |
| P5 | [human specify] → r24 | layout menu |
| P5 | [tool_3 translate] → r7_2 | `relayout` · `src/lib/layout.ts` |
| P5 | [tool_4 translate] → r11_2 | `ClusterMap.tsx` re-render |
| P6 | [human specify] → r25 | depth menu + Retrain |
| P6 | [tool_4 modify] → r9_2 | `buildTrainingSet` |
| P6 | [model_2 train] → r10_2 | `trainTree` |
| P6 | [tool_4 translate] → r12_2 | `TreeView.tsx` re-render |

## Images

None in the design.

## Open choices and defaults taken

- Stack: Vite + React + TypeScript frontend, Express (tsx) backend, Vitest tests.
- Model provider: `claude -p --output-format json` (CLAUDECODE removed) behind `callModel()`.
- Deterministic tools run in the browser (pure TS in `src/lib`), so interactions are instant.
- model_2 is a learned but non-generative model: a CART decision tree implemented locally.
- Persistence: none beyond the session (state in memory, undo history for r8 edits).
- Data: bundled sample corpus of headphone reviews with rating/price/helpful attributes; CSV upload
  (one `text` column, every other numeric column becomes r2).
- Layout: three columns — concepts (left), cluster map (center), decision tree + documents (right),
  with a suggestions strip under the map.
