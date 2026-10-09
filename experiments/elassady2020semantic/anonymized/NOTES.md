# NOTES — decisions the design did not determine

The design gave only the six expressions. It had no goal, no descriptions (system, processes or
representations), no references and no images. Every identifier was opaque (`r1` … `r25`). So
**everything below the level of "which roles, media, actors and operations exist in which order" was my
choice.** The plan I took without confirmation is in `PLAN.md`.

## 1. What the system is (the biggest decision)

I read the six processes as a **concept-based document clustering workbench with an explainable
surrogate model**. My reasoning from the grammar alone:

- P1 starts from `language*` + `numeric*` artifacts, so I took them to be documents with numeric attributes.
- A tool extracts, a model extracts and a tool expands (language → language → numeric), which reads as phrase mining → concepts → per-document feature vectors.
- Next comes `spatial*` followed by a `graph` from `assign`, i.e. a 2D layout and then a clustering.
- `numeric*` is then fed to `[model_2 train]`, which yields a second `graph`. I took this to be training data and a decision tree.
- Two `visual` outputs: one view per graph.
- The later processes then read naturally as: explore the tree (P2), edit the clusters (P3), review tool-generated suggestions (P4), re-lay-out (P5) and retrain (P6).

The same expressions could just as well describe a different domain, such as topic modelling with a
hierarchy or a labelling tool.

## 2. Per-representation contents (all inferred)

| id | chosen contents / format |
| --- | --- |
| r1 / r2 | `Doc {id, text, attrs: Record<string, number>}`. r2 = numeric attributes per document (sample: rating, price, helpful). |
| r3 | top 80 unigrams/bigrams by summed TF-IDF, df ≥ 2, stop-word filtered; first 60 sent to the model |
| r4 | `Concept {id, name, description, keywords[]}`, 6–10 concepts |
| r5 | `ConceptFeatures {conceptIds, weights[], scores[doc][concept]}`. Score = `1 − e^(−keyword hits)`. r5_1 has all weights = 1. r5_2 = human-set weights in 0–2 (0 removes the concept). |
| r6 | per concept: coverage (share of docs with score > 0) and distinctiveness (1 − mean cosine with the other active concepts' columns) |
| r7 | normalised (x, y) per doc: the first two PCA components of the weighted concept matrix, plus a small deterministic jitter |
| r8 | flat 2-level hierarchy, root → clusters → docs. k-means++ with deterministic seeding; k from 3–7 chosen by silhouette. Clusters are named by tool code after their top 1–2 concepts. |
| r9 | `{featureNames, X (weighted active concept scores), y (cluster id), docIds}` |
| r10 | CART decision tree (Gini), default max depth 3, min leaf 2 |
| r11 | SVG scatter with convex hulls, a legend and hover tooltips |
| r12 | SVG top-down tree. Each node shows its split concept, doc count and a stacked bar of cluster counts. |
| r13 | id of the clicked tree node |
| r14 | the training documents that reached that node |
| r15 | the clicked document |
| r16 | keyword matches in that document, highlighted inline and listed with the concept they belong to |
| r17 | doc ids selected on the map |
| r18 | `{kind: 'move', to}` or `{kind: 'new'}` |
| r19 | per doc: 0 if its cluster equals its leaf's prediction, otherwise the leaf's purity for the predicted cluster |
| r20 | `Suggestion {docId, from, to, confidence, rule}`, sorted by confidence |
| r21 / r22 | the top suggestion. On the map it is drawn as a pulsing ring plus a dashed arrow to the target cluster's centroid. |
| r23 | the Accept / Reject buttons. A rejection is remembered per (doc, target) pair. |
| r24 | "Arrange x-axis by": concept similarity (r7_1) or any r2 attribute. With an attribute, x = that attribute and y = r7_1's y. |
| r25 | max tree depth, 1–6 |

## 3. Process mechanics

- **Model provider.** Only `[model_1 extract]` is an LLM call. It goes through `callModel()` in
  `server/model.ts`, which runs `claude -p --output-format json --tools "" --system-prompt … --json-schema …`
  with the prompt on stdin, CLAUDECODE removed and a 180 s timeout. It reads `structured_output` and falls
  back to parsing `result`.
- **Model prompt** (`server/concepts.ts`). The system prompt defines a concept as a recurring theme that
  literal keywords can detect. The user prompt contains the phrase list with document frequencies and
  15 sample documents, asks for 6–10 concepts with 3–10 literal lowercase keywords each, and forbids
  reusing a keyword across concepts.
- **Validation of the generative output (`~`).** The code drops nameless or duplicate concepts, removes
  keywords repeated across concepts, and removes keywords that never occur in the corpus. It fails if
  fewer than 2 concepts survive. The UI shows a loading state, any error with a "Try again" link, and a
  "Regenerate" button. Nothing is committed until the human presses "Build".
- **`[model_2 train]`** is a learned but non-generative model: a CART tree written in TypeScript. No ML library is used.
- **Where tools run.** All deterministic tools run in the browser as pure TypeScript, so interactions are instant. Only the LLM call goes through the backend.
- **When P1 runs.** Three explicit buttons: "Mine key phrases", "Extract concepts with model", and
  "Build clusters & explanation". After the build, the concept panel stays visible in compact form.
  "Rebuild" re-runs P1 from the current weights, which resets the cluster edits.
- **P3/P4 loops.** Every r8 version is kept in a history. "Undo edit" pops it.
- **P4 runs automatically.** The tool step (`tool_5`) recomputes on every change to r8 or r10, so the next suggestion appears as soon as one is handled.
- **P4 suggestions use the tree's training-time leaves.** The design's P4 state has r8 and r10 but not
  r9, so disagreement is computed from leaf membership rather than by re-predicting.
- **Stale explanation.** After cluster edits the tree is marked stale with a "clusters changed — retrain"
  badge. Otherwise the badge shows fidelity, i.e. the tree's accuracy on the current clusters. P6 retrains
  on relabelled r9 (`relabel`), so the concept features are kept as they are and only the labels change.
- **P2 highlighting.** r16 needs the concept keywords (r4), even though r4 is not in P2's state. I used
  r4 as implementation context. Selecting a node does **not** highlight its documents on the map, because
  P2's states do not include r11.
- **P5.** Only the x-axis changes, so the clusters' vertical structure from r7_1 survives. Choosing
  "concept similarity" restores r7_1 exactly.
- **New clusters** created in P3 are named "Cluster N".

## 4. Layout and styling

- A header with a three-step indicator: Corpus → Concepts → Clusters & explanation.
- **Setup screen:** two columns, the corpus table and phrase chips on the left and the concept panel on the right.
- **Workspace screen:** three columns:
  - concepts with weight sliders and coverage/distinctiveness bars;
  - the cluster map with its legend and edit bar, and a suggestion card below it;
  - the explanation tree with depth and retrain controls, and the node documents with highlighted text below it.
- **Map selection:** click to select, shift-click to add, drag to brush. Clicking a legend entry selects that cluster's documents.
- **Colours:** a Tableau-10-like palette for clusters and pastel colours for concepts. The look is a neutral light UI in plain CSS, with no CSS framework.

## 5. Libraries and data

- **Stack:** React 19 + Vite + TypeScript, Express 5 run via tsx, and Vitest. There are no charting or ML libraries: PCA, k-means, silhouette, CART and the convex hull are hand-written.
- **Sample data:** 50 headphone reviews I wrote, with rating, price and helpful attributes.
- **CSV upload:** a `text` column, and every all-numeric column becomes an attribute.
- **Persistence:** none, only in-memory session state.
- **Testing:** `playwright-core` was installed as a dev dependency only to drive a headless walkthrough of the six processes during verification. The app does not need it.

## 6. Verification

- `npm run typecheck`, `npm test` (8 tests) and `npm run build` all pass.
- A headless-browser walkthrough against the production server, using the real Claude CLI, reached every
  transformation in all six processes with no console errors:
  - P1: phrases → concepts → weight edit → build;
  - P2: node → docs → highlights;
  - P3: multi-select → new cluster;
  - P4: accept and reject;
  - P5: x-axis = price;
  - P6: depth 4 → retrain.

## 7. Did the design remind me of a published system?

**Not of one specific system with confidence.** The structure did remind me of two families I know:

- **LLM concept induction over text, e.g. LLooM (Lam et al., CHI 2024),** where an LLM distils
  documents into named, interpretable concepts that are then scored per document. That knowledge shaped:
  - calling r4 "concepts" with a name and description, and building r5 as a per-document concept score
    matrix. LLooM scores concepts with an LLM; I used deterministic keyword matching instead, because the
    design has `[tool_2 expand]` there and not a model.
- **Interpretable / explainable clustering in visual analytics,** e.g. explaining clusters with a surrogate
  decision tree, and the general "train a surrogate tree on cluster labels" idea from XAI (as in ExKMC-style
  work). That knowledge shaped:
  - reading `[model_2 train] → graph` as a decision tree whose features are the concepts;
  - P4 as "the tree and the clustering disagree → suggest moving the document";
  - the fidelity badge.

These are guesses I made under ambiguity, not facts taken from the design. The design itself fixed only
the step structure: which representations exist, their roles and media, which actor performs each step,
and how the processes connect.
