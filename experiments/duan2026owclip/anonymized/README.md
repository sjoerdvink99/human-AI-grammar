# Concept Builder (implementation of `design.json`, "System X")

![Screenshot of the rebuilt app](screenshot.webp)

An interactive tool for building a visual-concept classifier. You load images, the system pulls out object crops
and embeds them, you find and name a concept, enrich it with generated phrases, pick positive and negative
examples, then train and evaluate a linear classifier.

## Run

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm test           # unit tests for the deterministic tools
```

Requires the `claude` CLI to be installed and logged in. Every model step goes through `callModel()` in
`server/model.ts`, which runs `claude -p … --output-format json --json-schema …` with `CLAUDECODE` removed from the
environment. To use a different provider, change only that function. You can set the model for each role with
`MODEL_1`, `MODEL_2`, `MODEL_3` (defaults: sonnet / haiku / haiku) and the number of parallel calls with
`MODEL_CONCURRENCY` (default 4). Data is stored under `data/` (override with `DATA_DIR`).

With no images of your own, click **Add 16 sample scenes** on the Ingest step. This draws synthetic scenes of coloured,
striped, dotted and solid shapes locally, with no network access.

## Design → code map

| Process | Step | Code |
|---|---|---|
| P1 | `[model_1 extract]` r1→r2 | `server/pipeline.ts` `extractCrops` |
| P1 | `[model_2 assign]` →r3 | `pipeline.ts` `assignCategories` |
| P1 | `[tool_2 select]` →r4 | `pipeline.ts` `selectUsable` |
| P1 | `[model_2 translate]` →r5 | `pipeline.ts` `embedImages` |
| P2 | `[tool_1 assign]` →r6 | `server/ml.ts` `kmeans` (`POST /api/map`) |
| P2 | `[tool_1 translate]` →r7 | `ml.ts` `pca2` + `client/src/views/DiscoverView.tsx` `MapTab` |
| P2 | `[human select]` →r8 | lasso on the map in `MapTab` |
| P2 | `[tool_2 select]` →r9 | `DiscoverView.tsx` `pointInPolygon` |
| P2/P3 | `[human assign]` →r10 | `DiscoverView.tsx` `NameConcept` → `POST /api/concept` |
| P3 | `[tool_2 select]` →r11 | `ml.ts` `farthestPointSample` (`GET /api/sample`) |
| P3 | `[human select]` →r12 | click on a tile in `ExampleTab` |
| P3 | `[tool_2 match]` →r13 | `ml.ts` `nearest` (`POST /api/match`) |
| P4 | `[tool_2 compose]` →r14 | `pipeline.ts` `composePhrasePrompt` |
| P4 | `[model_3 generate]~` →r15 | `pipeline.ts` `generatePhrases` |
| P4 | `[tool_2 decompose]` →r16 | `pipeline.ts` `decomposePhrases` |
| P4 | `[human select]` →r17 | checkboxes in `DescribeView.tsx` |
| P5 | `[model_2 evaluate]` →r18 | `pipeline.ts` `scoreRelevance` |
| P5 | `[tool_2 translate]` →r19 | `ml.ts` `histogram` + `components/Histogram.tsx` |
| P5 | `[human specify]` →r20 | threshold form / histogram click in `CollectView.tsx` |
| P5 | `[tool_2 select]` →r21, r22 | `ml.ts` `selectCandidates` (`POST /api/candidates`) |
| P5 | `[human select]` →r23, then →r24 | positive grid, then negative grid in `CollectView.tsx` |
| P6 | `[model_2 translate]` →r25 | `pipeline.ts` `embedTexts` |
| P6 | `[tool_3 compose]` →r26 | `ml.ts` `meanVector` |
| P6 | `[tool_3 expand]` →r27, r28 | `ml.ts` `expandTrainingSet` |
| P6 | `[tool_3 train]` →r29, r30 | `ml.ts` `trainLogistic` |
| P7 | `[tool_3 evaluate]` →r31 | `ml.ts` `evaluateClassifier` (`POST /api/evaluate`) |
| P7 | `[tool_2 translate]` →r32 | `components/MetricsChart.tsx` |

State fields are named after the identifiers. See the `// rN` comments in `server/store.ts`.
