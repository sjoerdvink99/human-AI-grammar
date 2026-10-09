# PLAN — System X

The design (design.json) has three processes, no goal or descriptions, no representation
descriptions, no references and no images. Read together, the expressions describe a
**multi-label image classification workbench**. A domain expert (human_1) inspects
label statistics, picks a model and a training config, and trains a classifier. They then
look at its predictions and class-activation heatmaps, rank problem cases, draw masks
showing where the model *should* look, and retrain with an attention loss. A second
person (human_2, the technical reviewer) reviews the result before human_1 accepts or
rejects it, which loops back. Process 3 is a shortcut: instead of drawing masks, human_1
approves heatmaps that already look right, and those become masks for retraining.

Following the skill's instruction, I took my recommended default for every open choice
without asking.

## Stack (empty repo → minimal stack)

- Node 20 + TypeScript throughout. PyTorch is not installed, so the classifier is a small
  CAM-style patch network with hand-written forward/backward passes and Adam (`server/ml`).
- Backend: Express (`server/`), run with `tsx`. Workspace persisted as JSON under `data/`.
- Frontend: React 19 + Vite (`web/`), no UI library. Heatmaps and masks drawn on `<canvas>`,
  charts in plain SVG.
- Tests: vitest for the tool steps and the model. `npm run check` runs `tsc`.
- Model provider: the `[model assign]` step goes through one function,
  `assignLabels()` in `server/model/assign.ts`. The default provider is the trained classifier
  (`classifier_1`/`classifier_2` are in the input state, and the loop only makes sense if
  predictions come from them). A `claude` provider (`MODEL_PROVIDER=claude`) calls
  `claude -p … --output-format json` with `CLAUDECODE` removed, through `callModel()` in
  `server/model/claude.ts`. That single function is the swap point for the CLI provider.

## Representations

| id | type | contents | file |
| --- | --- | --- | --- |
| images | `ImageItem[]` (visual*) | 64×64 RGB images, served as PNG | server/state.ts, server/data/* |
| labels | `LabelTable` (tabular) | label names + 0/1 row per image | shared/types.ts |
| label_statistics | `LabelStatistics` (tabular) | per-label count/frequency, pairwise co-occurrence counts, labels-per-image histogram | server/tools/extract.ts |
| cooccurrence_view | `CooccurrenceView` (visual) | matrix cells + bars spec, rendered as SVG | shared/translate.ts, web/src/components/CooccurrenceView.tsx |
| model_choice | `ModelChoice` (categorical) | `linear-cam` \| `mlp-cam-small` \| `mlp-cam-large` | shared/types.ts |
| training_config | `TrainingConfig` (record) | epochs, learningRate, batchSize, trainFraction, valFraction, seed, threshold, attentionWeight, refineFrom | shared/types.ts |
| training/validation/test_images | `Split` (visual*) | image id lists per split | server/tools/decompose.ts |
| classifier (_1, _2) | `ClassifierRecord` (numeric) | weights + architecture + training history; versions kept | server/ml/classifier.ts |
| predictions / updated_predictions | `Predictions` (label tabular) | per image: probability per label + thresholded labels | server/model/assign.ts |
| heatmaps | `Heatmaps` (visual*) | per image × label: 7×7 patch evidence grid, rendered as overlay | server/tools/heatmaps.ts |
| focus_label | string (categorical) | one of the label names | round state |
| ranking_criterion | `RankingCriterion` (categorical) | false_negatives \| false_positives \| uncertain \| highest_loss | shared/types.ts |
| ranked_cases | `RankedCase[]` (tabular) | training images ranked by criterion for focus label | server/tools/rank.ts |
| selected_images | string[] (selection visual*) | ids picked from ranked cases | round state |
| annotation_masks | `Record<id, mask>` (instruction spatial*) | 64×64 binary masks painted by human_1 | web/src/components/MaskEditor.tsx |
| performance_metrics | `PerformanceMetrics` (evaluation tabular) | per-label precision/recall/F1/accuracy/AUC on test split, before vs after | server/tools/evaluate.ts |
| attention_comparisons | `AttentionComparison[]` (visual*) | before/after heatmap + mask + fraction of evidence inside mask | server/tools/compare.ts |
| technical_review | string (evaluation language) | human_2's written review | round state |
| approved_heatmaps | `{imageId,label}[]` (selection visual*) | heatmaps human_1 approved | round state |
| accepted_masks | masks (instruction spatial*) | approved heatmaps thresholded into masks | server/tools/masks.ts |

## Transformations

| process | step | implementation |
| --- | --- | --- |
| 1 | tool extract → label_statistics | `extractLabelStatistics` server/tools/extract.ts |
| 1 | tool translate → cooccurrence_view | `translateCooccurrence` shared/translate.ts + CooccurrenceView.tsx |
| 1 | human_1 select → model_choice | model cards in TrainView.tsx |
| 1 | human_1 specify → training_config | config form in TrainView.tsx |
| 1 | tool decompose → splits | `decomposeDataset` server/tools/decompose.ts |
| 1 | tool train → classifier_1 | `trainClassifier` server/tools/train.ts (async job + progress) |
| 2 | model assign → predictions_1 | `assignLabels` server/model/assign.ts |
| 2 | tool translate → heatmaps_1 | `computeHeatmaps` server/tools/heatmaps.ts |
| 2 | human_1 select → focus_label + ranking_criterion | selectors in RoundView.tsx |
| 2 | tool rank → ranked_cases | `rankCases` server/tools/rank.ts |
| 2 | human_1 select → selected_images | checkboxes in RankedCases table |
| 2 | human_1 specify → annotation_masks | MaskEditor.tsx (brush/eraser on canvas) |
| 2 | tool train → classifier_2 | `trainClassifier` with masks (attention loss) |
| 2 | model assign → updated_predictions | `assignLabels` with classifier_2 |
| 2 | tool evaluate → performance_metrics | `evaluatePredictions` server/tools/evaluate.ts |
| 2 | tool translate → attention_comparisons | `compareAttention` server/tools/compare.ts |
| 2 | human_2 evaluate → technical_review | review panel (role switch to "ML reviewer") |
| 2 | human_1 evaluate → loop | Accept (classifier_2 becomes current) / Reject (keep classifier_1), then "Start next round" |
| 3 | human_1 select → approved_heatmaps | "Approve heatmaps" mode in the heatmap gallery |
| 3 | tool translate → accepted_masks | `heatmapsToMasks` server/tools/masks.ts |
| 3 | tool train → classifier_2 | `trainClassifier` with accepted masks; becomes current, new round starts |

## Images
The design contains none.

## Open choices and defaults taken
- Dataset: a built-in synthetic "shapes" dataset (with a planted spurious marker and correlated labels) plus upload of images + CSV.
- Ranking pool: training split, because the masks feed training.
- Persistence: JSON on disk in `data/`.
- Layout: three tabs (Dataset · Train · Analyze & refine) plus a role switch for human_1/human_2.
- Process 3's classifier_2 becomes the current classifier and a new process-2 round starts (connection 3→2).
