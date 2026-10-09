# PLAN — System X

The design has no goal, description, representation descriptions, references or images.
Only the four expressions are given. The plan below is the interpretation taken
(recommended default, adopted without waiting for confirmation as instructed).

## Interpretation

An **interactive machine-teaching tool for text classification**:

* The user loads a corpus of text documents (`r1`) with a metadata table (`r2`), selects
  the documents to work on (`r3`), labels a first batch, and a model "trains" a
  human-readable classifier (`r9`, a small rule/weight DSL — the *formal* artifact).
* Process 2 is the teaching loop: the system picks the next document, the model predicts
  its label, deterministic code scores the prediction with the classifier and explains it
  as term contributions, the user assigns the true label and may give feature feedback,
  the training set is updated and the classifier is retrained.
* Process 3 lets the user click a term in an explanation and see it in context across the corpus.
* Process 4 lets the user inspect the extracted feature vocabulary and tag terms with labels.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| r1 | artifact language* | document texts | `server/state.ts` (`corpus.documents`) |
| r2 | artifact tabular | document metadata table (id, title, source, length, …) | `server/state.ts` (`corpus.table`) |
| r3 | selection language* | the documents the user selected as working set | `state.selection` |
| r4 | artifact tabular | document-term matrix (TF-IDF) of the selection | `server/tools/features.ts` |
| r5 | artifact tabular | seed batch of rows to label | `server/tools/sampling.ts` |
| r6 | instruction language | labeling instructions for the batch | `server/tools/task.ts` |
| r7 | label categorical* | human labels for the batch rows | `state.seedLabels` |
| r8 | artifact tabular | training set (doc id, text, label, rationale terms); versioned | `state.trainingSet` |
| r9 | artifact formal | classifier in a weighted-term DSL; versioned history kept | `server/dsl.ts`, `state.classifiers` |
| r10 | artifact record | unlabeled pool (ids + scores) | `server/tools/pool.ts` |
| r11 | artifact record | next instance to label | `server/tools/sampling.ts` |
| r12 | label categorical | model's predicted label | `server/model/assign.ts` |
| r13 | evaluation numeric | per-label probabilities + confidence from executing r9 | `server/tools/evaluate.ts` |
| r14 | artifact record* | explanation items: term, label, weight, contribution | `server/tools/evaluate.ts` |
| r15 | instruction record | labeling question card | `server/tools/task.ts` |
| r16 | label categorical | user's true label | client `TeachView` |
| r17 | instruction record | feature feedback: rationale terms, terms to avoid, note | client `TeachView` |
| r18 | artifact categorical | outcome of applying feedback (`confirmed`/`corrected`/`new_label`) | `server/tools/task.ts` |
| r19 | selection categorical | a term chosen from the explanation | client |
| r20 | artifact language* | keyword-in-context snippets | `server/tools/kwic.ts` |
| r21 | artifact record* | feature list (term, document frequency, mean tf-idf) | `server/tools/features.ts` |
| r22 | label categorical* | label tags the user gives to features | `state.featureLabels` |

## Transformations

| process | step | code |
| --- | --- | --- |
| 1 | human select → r3 | `CorpusView` checkboxes/filter, `POST /api/selection` |
| 1 | tool_1 extract → r4 | `extractFeatures` |
| 1 | tool_2 extract → r5 | `extractSeedBatch` |
| 1 | tool_4 execute → r6 | `buildBatchInstruction` |
| 1 | human assign → r7 | `SeedView` label buttons |
| 1 | tool_2 compose → r8 | `composeTrainingSet` |
| 1 | model train → r9 | `modelTrain` (Claude CLI) + DSL validation |
| 2 | tool_1 extract → r10 | `extractPool` |
| 2 | tool_2 extract → r11 | `extractNextInstance` (uncertainty sampling) |
| 2 | model assign → r12 | `modelAssign` (Claude CLI) |
| 2 | tool_3 evaluate → r13 | `evaluateInstance` (executes DSL) |
| 2 | tool_3 translate → r14 | `translateExplanation` |
| 2 | tool_4 execute → r15 | `buildQuestion` |
| 2 | human assign → r16 | `TeachView` label buttons |
| 2 | human specify → r17 | `TeachView` feedback form |
| 2 | tool_4 execute → r18 | `applyFeedback` |
| 2 | tool_2 compose → r8_2 | `composeTrainingSet` (append) |
| 2 | model train → r9 (loop) | `modelTrain`, then back to step 1 of process 2 |
| 3 | human select → r19 | click on an explanation term |
| 3 | tool_4 extract → r20 | `extractKwic` |
| 4 | tool_4 extract → r21 | `extractFeatureList` |
| 4 | human assign → r22 | `FeaturesView` label menu |

## Open choices (defaults taken)

* Stack: Vite + React + TypeScript client, Express + TypeScript server (tsx), vitest.
* Model provider: Claude Code CLI (`claude -p --output-format json`, `CLAUDECODE` removed) behind `callModel()`.
* Persistence: in-memory server state, saved to `data/state.json`.
* Layout: one page, tabs for the four processes plus a persistent sidebar with the training set and classifier.
* Built-in sample corpus (customer messages) + CSV upload.
