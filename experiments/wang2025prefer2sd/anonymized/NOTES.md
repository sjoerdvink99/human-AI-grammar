# NOTES — decisions the design did not determine

The design gives three processes as bare expressions. It has no name (beyond "System X"), no goal, no description
(for the system or any process), no representation descriptions, no references and no images. Identifiers are opaque
(`r1` … `r25`). Therefore **almost every semantic choice below is mine**; the design fixed only the order of steps, the
actor type of each step, each representation's role/medium/collection-ness, the loops and the connections between
processes.

## What the design did fix (and how it was honoured)

* Step order, actors and operations: one function or UI action per step, named after the produced identifier
  (`extractR3R4`, `translateGraphs`, … `evaluateR24`), see README "Design → code map".
* `model_1` … `model_5` are five separate prompts/roles; `tool_1` … `tool_4` are deterministic code grouped by
  instance (`tool_3` = match/select/compose/execute, `tool_4` = metric computation).
* Representations that drop out of a state are not used later: e.g. `evaluateR18` only uses r11, r17, r13;
  `model_3` sees only r11, r15, r13; `model_5` sees r9, r19, r22 (r20/r21 are folded into r22 by `tool_3 execute`).
* Loops: process 2 returns to `r12_1 + r13_1` (rerun from the filter step with an edited spec, rounds kept);
  process 3 returns to `r9_1 + r19_1` (labels updated, versions kept in `r19History`).
* Versioned reuse: process 3 re-enters the process 2 pipeline as `r12_2 … r18_2`, so it reuses the same code with a
  different query (r25) and a spec r13_2 that starts as a copy of r13_1.
* Process 3's starting state requires r9, r11, r13 and r18, so labeling is gated on a working set and a finished search.

## Interpretation of the representations (all inferred)

| id | chosen meaning |
|---|---|
| r1 | uploaded CSV of items; required columns `id`, `image`, `structure` |
| r2* | one image per row |
| r3* | per-row node-link graph parsed from the `structure` column (`a > b; b > c`) |
| r4 | typed metadata table (numeric columns auto-detected) + readable structure text |
| r5*, r6* | per-item vectors from structure and from image, 6 model-defined interpretable axes, values 0–1 |
| r7 | r4 joined with `g_*` (r5) and `v_*` (r6) columns |
| r8* | 2-D position per item (PCA of z-scored r5+r6) |
| r9 | working set (rows), brushed on the map |
| r10 | focus set (rows), brushed on the map in a second brush mode |
| r11 | query item (record) clicked in the focus-set list |
| r12* | three nearest-neighbour tables: structure, image, metadata (Gower-style) |
| r13 | search spec: channel weights, candidates per channel, k, per-column filters, free-text relevance criterion, min relevance |
| r14* | r12* after per-channel depth + filters |
| r15 | weighted reciprocal-rank fusion (K=10), top k |
| r16 | model relevance judgement per fused result (0–1 + reason) |
| r17 | results with relevance ≥ threshold |
| r18 | metrics: results, requested k, mean/min relevance, channel agreement, per-channel share, filters applied |
| r19 | human labels over the working set from a user-defined label set |
| r20, r21 | model label proposals; confidence + rationale |
| r22 | kNN (k=3, inverse-distance votes on z-scored embeddings) predictions joined with r20/r21, agreement flag |
| r23 | ≤6 items chosen by a model for human review, with priority and reason |
| r24 | labeling metrics: working set size, labeled, coverage, label distribution, kNN leave-one-out accuracy, model–kNN agreement, queue size |
| r25 | review item (record) clicked in r23 |

Two human `select` steps in a row at the end of process 1 (r9 then r10) were read as two *different* selections on
the same map, made with one brush tool that has two target modes.

## Stack and libraries

* Node 20, Express 4 (only runtime dependency), ESM, no build step. Vanilla JS frontend, hand-drawn SVG scatter plot
  (no chart library), `node:test` for tests. Python + Pillow only to generate the sample dataset.
* Default port 5173 (`PORT` overrides).

## Model calls and prompts

* One function `callModel({role, system, prompt, files, validate})` in `server/llm.js`; spawns
  `claude -p --output-format json`, prompt on stdin, `CLAUDECODE` deleted from env. Text-only steps run with
  `--tools ""`; the image step runs with `--tools Read --allowedTools Read` and lists absolute image paths so the CLI
  reads them. One retry with the validation error appended. Responses cached on disk by sha256(role+prompt).
* JSON extraction tolerates fences/prose; every output is validated in code (ids complete, vector length, values
  clamped to [0,1], labels restricted to the label set, review ids restricted to r22).
* "Embeddings" via an LLM: since no embedding API is available, model_1/model_2 define 6 interpretable axes on the
  first batch and score items on them; later batches reuse the axes. Batches: 40 graphs, 12 images.
* Prompts (summarised): model_1 "structure encoder"; model_2 "image encoder" (colour, layout, shapes, contrast,
  complexity); model_3 "relevance judge" given query, criterion, candidates; model_4 "careful data labeler" from
  few-shot examples with calibrated confidence; model_5 "active-learning advisor" prioritising disagreement, low
  confidence, and items unlike labeled examples. Embedding columns are stripped from model_3/4/5 prompts.
* Process 1 runs end-to-end on one click ("Build map"); process 3's model_4 → execute → model_5 → metrics run as one
  "assist round"; process 2/3 search steps after the human spec run as one "run search" action. Progress is shown in
  the header (server-side job, polled once a second).

## Layout, styling, interaction

* Header: dataset controls (load sample, upload CSV+images), Build map, job status/errors.
* Left: map card (scatter with rectangle brush, shift adds, click toggles a point, click empty space clears; colour
  by any column or by label; rings for r9 / r10 / r17, star for the query or review item; hover tooltip with image)
  and the enriched table with mini bar glyphs for r5/r6 vectors.
* Right: two tabs for process 2 and 3. Results show fused rank per channel, relevance bars, model reasons; dropped
  (below-threshold) results stay visible but faded so r16 vs r17 is legible. Rounds table compares specs and metrics
  across loop iterations; any round can be viewed.
* In the review assign step only results inside the working set can be ticked (r19 lives over r9); the label defaults
  to the existing label, else model_4's proposal.
* Neutral light theme, system font, one accent colour per selection kind.

## Data, persistence

* Bundled sample: 36 *fictional* emblems generated by `scripts/make_sample.py` (field colour, optional band, optional
  symbol; region, founding year, population). Uploads go to `data/uploads/<timestamp>/`.
* Single-user state persisted to `data/state.json`; rebuilding the map resets selections, search and labels.

## Verification done

* `npm test`: 9 unit tests pass (pipeline functions, validation, CSV parsing, and the model wrapper against a fake CLI
  that fails if `CLAUDECODE` leaks).
* Full walkthrough against the real `claude` CLI on the sample: process 1 (4 model calls, ~60 s cold), process 2 with
  two rounds (second round changed weights + region filter, verified that only matching rows survive), process 3 with
  label set, assist round, review item from r23, review search, assign → r19 grew from 3 to 5 labels, and the history
  showed both versions. Browser check with headless Chromium: no console errors; brushing writes r9/r10.
* Known simplification: r24 (and r20–r23) belong to an assist round, so after a review-assign they still describe the
  state at the time of that round until the next "Run assist round".

## Did the design remind me of a published system?

Not of one specific system I can name with confidence. The shape — extract graph + image features, embed each with
a model, compose into a table, project to 2-D, brush subsets, then similarity search with multiple channels and
model-based relevance judgement, then assisted labeling with active-learning-style review — resembles a family of
visual-analytics tools for embedding exploration and interactive labeling (e.g. embedding-projector-style
exploration tools and VA labeling systems in the visualization literature), and possibly a materials- or
molecule-discovery tool where graphs and images come from the same items. I did not identify the original.

Choices that came from this general background knowledge rather than from the design:
* reading r8* as a 2-D projection (PCA) of the embeddings and r9/r10 as brushed subsets of a scatter plot;
* reading r12* as per-modality nearest-neighbour lists and r15 as rank fusion (reciprocal-rank fusion);
* reading process 3 as an active-learning loop (model proposals + classifier + "which items to review next");
* the kNN classifier for `tool_3 execute` and leave-one-out accuracy / agreement metrics for `tool_4 evaluate`;
* the domain of the sample data (emblems with composition graphs) is entirely my invention to make the app runnable.
