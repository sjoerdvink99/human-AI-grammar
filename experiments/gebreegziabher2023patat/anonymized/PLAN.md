# PLAN — implementing "System X" from design.json

The design has no goal, no description, no representation descriptions, no references and no images.
All meaning is inferred from the structure of the 11 expressions. The reading that makes every step
consistent is an **interactive weak-supervision (data-programming) labeling tool for a text dataset**:

* a human loads a table of text rows, defines a label schema and labels a few rows;
* tools extract primitives (words / phrases) and generate candidate **labeling functions** (small
  programs, `formal`), then select good ones;
* a label model is trained over the labeling-function outputs (numeric weights) and assigns labels
  to every row; matched text spans explain each prediction; the human labels more and the loop repeats.
* side processes: build an LF from a highlighted span, edit an LF and see its matches, filter rows
  by an LF, train on a hand-picked LF subset, change the schema, cluster rows by an embedding,
  let an LLM label rows, aggregate LF votes, and rank the table for review.

(Per the experiment instructions this plan is not waiting for confirmation — defaults below are taken.)

## Stack (empty repo → minimal stack)

* Vite + React + TypeScript single-page app (`src/`).
* Express + tsx backend (`server/`) used **only** for model calls that need the LLM.
* One provider function `callModel()` in `server/provider.ts` that spawns
  `claude -p --output-format json --json-schema … --tools ""` with `CLAUDECODE` removed from env.
* Deterministic tools and the trainable label model live in `src/core/` (pure TS, unit tested with vitest).
* State in a React reducer, persisted to `localStorage`.

## Representations

| id | type | contents | file |
|---|---|---|---|
| r1 `dataset` | artifact tabular | rows `{id, text, ...extra columns}` from CSV upload or bundled sample | `src/core/types.ts` `Row[]` |
| r2 `schema` (r2_2 after edit) | artifact record | `{name, textColumn, labels: string[], description}` | `types.ts` `Schema` |
| r3 `humanLabels` (r3_2 after remap) | label record* | `{rowId, label}` per human-labelled row | `types.ts` `HumanLabel` |
| r4 `primitives` | artifact record* | `{kind: word\|bigram, value, countsByLabel, docFreq}` | `core/primitives.ts` |
| r5 `candidateLFs` (r5_2 after span LF) | artifact formal* | LF code in a tiny DSL `when word("refund") -> billing` plus source | `core/lf.ts` |
| r6 `selectedLFs` (r6_2 after edit) | artifact formal* | subset of r5 passing quality thresholds | `core/generate.ts` |
| r7 `weights` | artifact numeric | per-LF weight per class + class bias | `core/labelModel.ts` |
| r8 `predictions` | label record* | `{rowId, label, confidence, probs}` | `labelModel.ts` |
| r9 `evidence` | selection language* | matched phrases per row that support the predicted label | `core/match.ts` |
| r10 `pickedLFs` | artifact formal* | LFs the human ticked | UI state |
| r11 `customWeights` | artifact numeric | weights trained on r10 | `labelModel.ts` |
| r12 `customPredictions` | label record* | predictions from r11 | |
| r13 `spanSelection` | selection language | text highlighted by the human in a row | `DataTable.tsx` |
| r14 `matchSpans` | selection spatial* | `{rowId, start, end}` character ranges where the edited LF fires | `match.ts` |
| r15 `focusedLF` | selection formal | one LF clicked in the list | UI state |
| r16 `coveredRows` | selection tabular | row ids the focused LF fires on (table filter) | `match.ts` |
| r17 `remappedLFs` | artifact formal* | LFs rewritten for the new schema | `core/schemaEdit.ts` |
| r18 / r19 | artifact formal* | regenerated / reselected LFs under r2_2 | `generate.ts` |
| r20 / r21 | numeric / label record* | retrained weights / predictions under r2_2 | |
| r22 `embeddingAspect` | instruction categorical | `tone \| intent \| topic` | `ExplorePanel.tsx` |
| r23 `embeddings` | artifact numeric* | an 8-dim vector of scores per row, produced by the LLM | `server/ops.ts` |
| r24 `clusters` | label record* | k-means cluster per row | `core/cluster.ts` |
| r25 `llmMode` | instruction categorical | `zero-shot \| few-shot-3 \| few-shot-all` | `LlmPanel.tsx` |
| r26 `llmLabels` | label record* | `{rowId, label, rationale}` from the LLM | `server/ops.ts` |
| r27 `aggregation` | instruction categorical | `majority \| unanimous \| first-match` | `Toolbar` |
| r28 `lfVotes` | label record* | all LF votes per row | `match.ts` |
| r29 `voteLabels` | label record* | aggregated vote per row | `core/aggregate.ts` |
| r30 `sortKey` | instruction categorical | `uncertain-first \| confident-first \| disagreement \| label \| original` | Toolbar |
| r31 `rankedRows` | artifact tabular | r1 reordered | `core/rank.ts` |

## Transformations (process order)

| # | step | implementation |
|---|---|---|
| P1 | human generate r2 | `SchemaEditor` create form |
| P1 | human assign r3 | label buttons in each table row |
| P2 | tool_2 extract r4 | `extractPrimitives()` |
| P2 | tool_1 generate r5 | `generateLFs()` |
| P2 | tool_1 select r6 | `selectLFs()` |
| P2 | model_1 train r7 | `trainLabelModel()` (local logistic regression; see NOTES) |
| P2 | model_1 assign r8 | `predict()` |
| P2 | tool_2 match r9 | `evidenceSpans()` |
| P2 | human assign → loop | labelling more rows reruns P2 (auto, plus "Run pipeline" button); round history kept |
| P3 | human select r10 → train r11 → assign r12 | LF checkboxes + "Train on picked LFs" |
| P4 | human select r13 → tool_1 generate r5_2 | highlight text in a row → "Make LF" popover |
| P5 | human modify r6_2 → tool_2 match r14 | LF code editor with live highlight preview |
| P6 | human select r15 → tool_2 match r16 | click LF → filter table |
| P7 | human modify r2_2 + r17 → tool_1 assign r3_2 → generate r18 → select r19 → train r20 → assign r21 | schema edit dialog with label mapping, "Apply & retrain" |
| P8 | human specify r22 → model_2 translate r23 → tool_3 assign r24 | Explore panel; Claude CLI embedding; k-means; scatter |
| P9 | human specify r25 → model_3 assign r26 | LLM panel; Claude CLI labeling |
| P10 | human specify r27 → tool_2 match r28 → tool_3 assign r29 | aggregation menu, "Vote" column |
| P11 | human specify r30 → tool_3 rank r31 | sort menu above the table |

## Images
None in the design.

## Open choices and defaults taken
* Provider: Claude Code CLI (`sonnet` by default, `CLAUDE_MODEL` env overrides).
* Persistence: browser localStorage.
* Layout: header, main data table, right-hand tabbed panel (LFs / Model / Explore / LLM / Schema).
* Sample dataset: bundled customer-support messages (CSV upload also supported).
* model_1 runs locally (see NOTES.md for why).
