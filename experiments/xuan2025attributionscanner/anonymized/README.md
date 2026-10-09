# System X — model error audit

![Screenshot of the rebuilt app](screenshot.webp)

A web application built from the Human‑AI grammar design in `design.json`. It audits an image
classifier: runs it over a labelled image set, lays the images out in a 2‑D map of the model's
features, clusters them, shows where (and why, via saliency) the model fails, lets a person
annotate failure clusters, and fixes the model by masking annotated spurious evidence and
retraining.

## Run

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) logged in. No API key is used.

```bash
npm install
npm run make-data   # generates the bundled synthetic dataset (data/datasets/shapes)
npm run dev         # API on :3001, UI on http://localhost:5173
# or: npm start     # builds the UI and serves everything on http://localhost:3001
```

Then: **Run analysis** → click a red region → inspect saliency → annotate as *Spurious cue* with
the concept(s) → **Fix & retrain** → the new model version is analysed automatically and listed in
*Model versions* with its accuracy.

`npm test` runs all five processes end to end with a stub model; `npm run typecheck`, `npm run build`.

Environment: `CLAUDE_MODEL` (passed as `--model`), `CLAUDE_BIN`, `CLUSTERS` (k for k‑means, default 6),
`PORT`, `DATA_DIR`.

### Own datasets

`data/datasets/<name>/images/*.png|jpg`, `labels.csv` with columns `id,file,label,split[,…meta]`
(`split` = `train` for the labelled reference set, `test` for audited images) and `concepts.json`
`{ "classes": [...], "concepts": [...] }`.

## The model

All `[model …]` steps go through one function, `callModel()` in `server/model/provider.ts`, which runs
`claude -p … --output-format json` with `CLAUDECODE` removed from the environment. Swap the provider
with `setProvider()`.

The classifier is a concept‑bottleneck model: Claude (vision) is the backbone that scores a fixed
concept vocabulary per image with a 4×4 location grid; the model parameters `r3` are one reliance
weight per concept; Claude (text) is the head that classifies from the weighted concepts, learning
in‑context from the labelled reference split.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model extract]` r1+r3 → r4 | `modelExtract`, `extractConceptsBatch` — `server/pipeline/process1.ts`, `server/model/prompts.ts` |
| 1 | `[model assign]` r4 → r5 + r6 | `modelAssign`, `assignBatch` — same files |
| 1 | `[tool_1 extract]` → r7 saliency | `tool1ExtractSaliency` — `process1.ts` |
| 1 | `[tool_1 compose]` → r8 | `tool1ComposeEmbeddings` — `process1.ts` |
| 1 | `[tool_2 translate]` → r9 | `tool2Project` (UMAP) — `process1.ts` |
| 1 | `[tool_3 assign]` → r10 | `tool3Cluster` (k‑means) — `process1.ts` |
| 2 | `[tool_5 evaluate]` → r11 | `tool5EvaluateClusters` — `server/pipeline/process2.ts` |
| 2 | `[tool_4 extract]` → r12 | `tool4ExtractRegions` (convex hulls) — `process2.ts` |
| 2 | `[tool_4 translate]` → r13 | `tool4RenderShapes` — `process2.ts` |
| 2 | `[tool_5 compose]` → r14 + r15 | `OverviewMap.tsx`, `ClusterTable.tsx` (from `analyse()` in `server/index.ts`) |
| 3 | `[human select]` → r16 | click region/point/row — `OverviewMap.tsx`, `ClusterTable.tsx` |
| 3 | `[tool_5 select]` → r17 + r18 | `tool5SelectCluster` — `server/pipeline/process3.ts` |
| 3 | `[tool_5 translate]` → r19 | `tool5RenderOverlay` (sharp) — `process3.ts`; shown in `ClusterDetail.tsx` |
| 4 | `[human assign]` → r20 | annotation form — `AnnotationPanel.tsx`, `POST /api/annotations` |
| 4 | `[tool_6 evaluate]` → r21 | `tool6EvaluateAnnotations` — `server/pipeline/process4.ts` |
| 4 | `[human modify]` (loop) | Edit / Delete in `AnnotationPanel.tsx` |
| 5 | `[tool_7 select]` → r22 | `tool7Select` — `server/pipeline/process5.ts` |
| 5 | `[tool_7 modify]` → r23 | `tool7Augment` — `process5.ts` |
| 5 | `[tool_7 train]` → r3_2 | `tool7Train` — `process5.ts`; versions in `data/models/<ds>/vN.json`, `FixPanel.tsx` |

See `PLAN.md` for the representation table and `NOTES.md` for every decision the design left open.
