# System X — attention-guided multi-label image classification

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from the Human-AI grammar design in `design.json`. A domain expert inspects a
multi-label image dataset, trains a classifier, looks at its predictions and class-activation heatmaps,
and corrects *where the classifier looks* by drawing masks or approving good heatmaps. An ML reviewer
writes a technical review of each refinement before the domain expert accepts or rejects it.

## Run

```bash
npm install
npm run build && npm start        # http://localhost:3001 (serves API + built UI)
# or, for development with hot reload:
npm run dev                       # UI on http://localhost:5173, API on :3001
```

Requirements: Node 20+. No API key is needed. The default `[model assign]` provider is the trained
classifier. Set `MODEL_PROVIDER=claude` to have the local Claude Code CLI label images instead
(`claude -p … --output-format json`, launched with `CLAUDECODE` removed).

```bash
npm run check   # TypeScript
npm test        # vitest: tools, gradient check, full train→refine loop, view rendering
```

Start from **1 · Dataset → Generate**. The synthetic shapes dataset has a planted shortcut: a yellow
corner tag that mostly appears with circles. It is a good first thing to find and correct.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[tool extract]` → label_statistics | `server/tools/extract.ts` `extractLabelStatistics` (GET `/api/label-statistics`) |
| 1 | `[tool translate]` → cooccurrence_view | `shared/translate.ts` `translateCooccurrence`, rendered by `CooccurrenceMatrix` in `web/src/components/Charts.tsx` |
| 1 | `[human_1 select]` → model_choice | model cards in `web/src/components/TrainView.tsx` (PUT `/api/model-choice`) |
| 1 | `[human_1 specify]` → training_config | config form in `TrainView.tsx` (PUT `/api/training-config`, validated by `validateConfig`) |
| 1 | `[tool decompose]` → training/validation/test images | `server/tools/decompose.ts` `decomposeDataset` (POST `/api/train`) |
| 1 | `[tool train]` → classifier_1 | `server/tools/train.ts` `trainClassifier`, model in `server/ml/classifier.ts` |
| 2 | `[model assign]` → predictions_1 | `server/model/assign.ts` `assignLabels` (`startRound` in `server/index.ts`) |
| 2 | `[tool translate]` → heatmaps_1 | `server/tools/heatmaps.ts` `computeHeatmaps`; overlay in `HeatImage.tsx` |
| 2 | `[human_1 select]` → focus_label + ranking_criterion | “Find problem cases” in `RoundView.tsx` `MaskFlow` |
| 2 | `[tool rank]` → ranked_cases | `server/tools/rank.ts` `rankCases` (POST `/api/rounds/:id/rank`) |
| 2 | `[human_1 select]` → selected_images | checkboxes on ranked cases (PUT `/api/rounds/:id/selection`) |
| 2 | `[human_1 specify]` → annotation_masks | `web/src/components/MaskEditor.tsx` (PUT `/api/rounds/:id/masks`) |
| 2 | `[tool train]` → classifier_2 | `trainClassifier` with attention targets (POST `/api/rounds/:id/retrain`) |
| 2 | `[model assign]` → updated_predictions | `assignLabels` with classifier_2 |
| 2 | `[tool evaluate]` → performance_metrics | `server/tools/evaluate.ts` `metricsFor` (test split, before vs after) |
| 2 | `[tool translate]` → attention_comparisons | `server/tools/compare.ts` `compareAttention` |
| 2 | `[human_2 evaluate]` → technical_review | “Technical review” panel, ML-reviewer role (PUT `/api/rounds/:id/review`) |
| 2 | `[human_1 evaluate]` → loop | “Decision” panel (POST `/api/rounds/:id/decision`), which starts the next round |
| 3 | `[human_1 select]` → approved_heatmaps | `ApproveFlow` in `RoundView.tsx` |
| 3 | `[tool translate]` → accepted_masks | `server/tools/masks.ts` `heatmapsToMasks` |
| 3 | `[tool train]` → classifier_2 | `trainClassifier` (POST `/api/rounds/:id/approve`), which becomes current and starts a new round |

Shared types for every representation are in `shared/types.ts`. They are named after the design identifiers.
