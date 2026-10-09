# Concept Lab

![Screenshot of the rebuilt app](screenshot.webp)

An interactive visual-analytics app, built from `design.json`, for defining visual concepts by labeling image
patches, training concept classifiers through active learning, and using the concepts to diagnose and compare
image-classification models.

## Run

Requirements: Node 20+, the `claude` CLI logged in (all model steps go through it).

```bash
npm install
npm run gen-data      # writes a synthetic 54-image dataset to data/images/<class>/*.png
npm start             # builds the client, serves app + API on http://localhost:3001
# or: npm run dev     # API on :3001, Vite dev server on :5173
```

Then press **Load model & preprocess** (about 1–2 minutes of model calls on first run; results are cached in `data/cache`).
To use your own data, replace `data/images/` with `data/images/<class name>/<image>.png` folders.

Checks: `npm run build` (type check + bundle), `npm test` (unit tests for the deterministic tools),
`node scripts/ui-walkthrough.mjs` (drives the human steps of process 3 in a headless browser against a running app).

## Model provider

Every model step calls `callModel()` in `server/model.ts`, which runs `claude -p <prompt> --output-format json --model <m>`
with `CLAUDECODE` removed from the environment, validates the JSON reply with zod (one retry), and caches it.
Replace that function to switch providers.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 Preprocess | `(images, ground_truth_labels)` | `loadDataset` — `server/tools/images.ts` |
| | `[model_1 assign]` | `classifyImages` — `server/taskModel.ts` |
| | `[tool_1 decompose]` | `decomposePatches` — `server/tools/images.ts` |
| | `[model_1 extract]` | `extractEmbeddings` — `server/taskModel.ts` (layers = attribute sets in `LAYERS`) |
| | `[tool_2 translate]` | `tsne`, `gridLayout` — `server/tools/layout.ts` |
| | `[tool_2 compose]` | `PatchView` — `client/src/components/PatchView.tsx` |
| 2 Summary | `[tool_4 evaluate]` | `computeModelMetrics` — `server/tools/metrics.ts` (served in `/api/state`) |
| | `[tool_2 translate]` | `ModelSummary` — `client/src/components/ModelSummary.tsx` |
| 3 Concept | `[human specify]` patch_filter | filter bar — `client/src/App.tsx` |
| | `[tool_2 select]` filtered_patches | `visible` memo — `client/src/App.tsx` |
| | `[human select]` selected_examples | click / drag on `PatchView` |
| | `[human specify]` concept_name | name field — `ConceptPanel.tsx` |
| | `[human assign]` labels (+ optional crop) | `assignSelected`, `CropModal.tsx`; `POST/PUT /api/concepts` |
| 4 Train | `[tool_3 expand]` | `augmentPatch` — `server/tools/augment.ts` (+ `cropPatch`) |
| | `[model_1 extract]` | `extractEmbeddings` on augmented patches — `trainConcept` in `server/index.ts` |
| | `[model_2 train]` | `trainConceptExtractor` — `server/conceptModel.ts` |
| | `[model_2 evaluate]` | `scoreConcept` — `server/conceptModel.ts` |
| | `[tool_2 compose]` scored_view | `PatchView` with `concept` overlay + histogram in `ConceptPanel.tsx` |
| | `[human specify]` confidence_filter | min/max sliders + presets — `ConceptPanel.tsx` |
| | `[tool_2 select]` candidate_patches | `candidates` memo — `client/src/App.tsx` |
| | `[human evaluate]` concept_judgment | judgment textarea → `POST /rounds/:n/judgment` |
| | `[human assign]` (loop) | +/− buttons on candidates, then **Retrain**; rounds kept in `concept.rounds` |
| 5 Diagnose | `[tool_4 select]` | `selectConceptPatches` — `server/tools/metrics.ts` |
| | `[tool_1 extract]` | `imagesOfPatches` — `server/tools/images.ts` |
| | `[tool_4 evaluate]` | `tcavScores`, `confusionMatrix` — `server/tools/metrics.ts` |
| | `[tool_2 compose]` | `AnalysisView.tsx` |
| | `[human evaluate]` diagnosis | diagnosis textarea → `POST /diagnosis` |
| 6 Compare | `[human specify]` comparison_model | model menu — `CompareView.tsx` |
| | `[model_3 assign]` | `classifyImages(…, model)` — `compare` in `server/index.ts` |
| | `[tool_4 evaluate]` ×2 | `confusionMatrix`, `differenceMatrix` — `server/tools/metrics.ts` |
| | `[tool_2 translate]` | `ComparisonCard` — `CompareView.tsx` |
| | `[human evaluate]` | judgment textarea → `POST /comparisons/:i/judgment` |
