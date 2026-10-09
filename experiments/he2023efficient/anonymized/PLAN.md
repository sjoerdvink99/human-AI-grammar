# PLAN — System X

The design has one process, a loop, with no goal, descriptions, representation texts, references or images.
Every meaning below is therefore inferred from the types alone and was taken as the default without waiting
for confirmation (per the experiment instructions).

## Interpretation

An **interactive visual labelling loop for a classifier**:
a dataset (r1) and a classifier's predictions on it (r2) → the human specifies what views they want (r3) →
scatterplot views are generated (r4*) → a second model learns a view-quality weighting (r5) and scores each view (r6*) →
the best views are kept (r7*) → the human brushes regions (r8*) and picks points (r9*) in them → the selected points are
resolved (r10*) and summarised (r11) → the human chooses a class label (r12) → the classifier is retrained, giving new
predictions, and the loop starts again.

## Representations

| id | type | contents (inferred) | file |
| --- | --- | --- | --- |
| r1 `dataset` | artifact tabular | rows: `id`, numeric feature columns, optional `label` | `src/shared/types.ts`, table in `src/client/components/DatasetPanel.tsx` |
| r2 `predictions` | artifact numeric | per row a probability vector over the class set (from model_1) | `types.ts`, shown as colour/confidence in views + class bars |
| r3 `viewSpec` | instruction record | `{features[], focus, targetClass?, maxViews, note}` | `SpecForm.tsx` |
| r4 `candidateViews*` | artifact visual | one 2-D scatterplot per feature pair + computed descriptors | `shared/tools.ts translateSpecToViews`, `Scatterplot.tsx` |
| r5 `viewModel` | artifact numeric | weight per view descriptor (−1…1) learned by model_2 | `server/models.ts trainViewModel`, `WeightBars.tsx` |
| r6 `viewScores*` | evaluation numeric | score 0…1 per candidate view (+ short reason) | `server/models.ts evaluateViews` |
| r7 `topViews*` | artifact visual | the k best views, large and brushable | `shared/tools.ts selectTopViews` |
| r8 `regions*` | selection spatial | rectangles drawn in a view, in data coordinates | `Scatterplot.tsx` brushing |
| r9 `pointPicks*` | selection spatial | individually clicked points (view + position) | `Scatterplot.tsx` click |
| r10 `selectedPoints*` | selection spatial | resolved points (row id + position) from r8 ∪ r9 | `shared/tools.ts extractSelectedPoints` |
| r11 `selectionStats` | evaluation numeric | count, unlabelled count, predicted-class distribution, mean entropy, purity | `shared/tools.ts evaluateSelection` |
| r12 `labelChoice` | instruction categorical | one class from the class set (or a new class) | `LabelPanel.tsx` |

## Transformations (process order)

| step | actor op | implementation |
| --- | --- | --- |
| 1 | human specify → r3 | `SpecForm` (button "Generate views") |
| 2 | tool_1 translate → r4* | `translateSpecToViews` (deterministic, client) |
| 3 | model_2 train → r5 | `POST /api/view-model/train` → `trainViewModel` (Claude CLI) |
| 4 | model_2 evaluate → r6* | `POST /api/view-model/evaluate` → `evaluateViews` (Claude CLI) |
| 5 | tool_2 select → r7* | `selectTopViews` |
| 6 | human select → r8*, r9* | brush / click in `Scatterplot` (top views) |
| 7 | tool_2 extract → r10* | `extractSelectedPoints` (runs live on every selection change) |
| 8 | tool_2 evaluate → r11 | `evaluateSelection` (live) |
| 9 | human specify → r12 | class buttons in `LabelPanel` |
| 10 | model_1 train → r1, r2 (loop) | `POST /api/classifier/train` → `trainClassifier` (Claude CLI, in-context classifier) |

Steps 2–5 run automatically one after the other once the human submits the spec; 7–8 run whenever the selection
changes. Step 10 closes the round; the app returns to the spec state (r3 kept) and keeps a round history.

## Open choices and defaults taken

- Stack: Vite + React + TypeScript client, Express (TypeScript via tsx) server, no database (state in the browser, rounds kept in memory, export as CSV).
- Model provider: Claude Code CLI (`claude -p --output-format json --json-schema …`, CLAUDECODE removed) behind `server/llm.ts callModel`.
- Model_1 "train": in-context learning — Claude sees the labelled rows and returns class probabilities for unlabelled rows (chunked); labelled rows get one-hot.
- Model_2 "train": Claude derives descriptor weights from the spec and from which views the human actually used in earlier rounds.
- Sample dataset bundled (synthetic, 3 classes, a few seed labels); CSV upload supported.
- Layout: left column = data/spec/history, right = view gallery, top views, selection + labelling.
