# Kansei Car Ideation

![Screenshot of the rebuilt app](screenshot.webp)

An interactive automobile-appearance ideation system built from `design.json` ("System X").
Designers expand emotional (Kansei) design directions on a thinking map, retrieve reference cars,
extract their component features, generate new car designs from prompts, compare designs on a
similarity canvas, and inspect prompt-keyword relevance heatmaps to refine prompts.

## Run

Requirements: Node 20+, the `claude` CLI logged in (all model steps call it).

```bash
npm install
npm run dev        # API on :3001 + Vite UI on http://localhost:5173
# or
npm run build && npm start   # single server on http://localhost:3001
npm run typecheck && npm test
```

Workflow: **1 · Prepare network** (run steps 1–3, review the words, build) → **2 · Ideate**
(start from a word, diverge, find reference cars, describe them, select/edit features, suggest a prompt,
generate, add a design to the map, import your own references) → **3 · Compare** → **4 · Refine**.

Models are configurable per design role: `MODEL_1` … `MODEL_6` (Claude model aliases, defaults in `server/llm.ts`),
`MODEL_CONCURRENCY` (default 4). Data lives in `data/` (`state.json`, `images/`, `embeddings.json`);
“New session” clears the ideation session but keeps the semantic network.

## Design → code

The only model provider entry point is `callModel()` in `server/llm.ts` (spawns `claude -p --output-format json`
with `CLAUDECODE` removed). Replace that function to swap providers.

| Process | Step | Code |
| --- | --- | --- |
| P1 Prepare Kansei semantic network | `[model_1 extract]` | `model1ExtractKansei` (server/models.ts), route `POST /api/prep/extract` |
| | `[tool_1 select]` | `tool1FilterWords` (server/tools/network.ts), `POST /api/prep/filter` |
| | `[model_1 modify]~` | `model1ConsolidateWords` + `applyGroups`, `POST /api/prep/consolidate` |
| | `[human select]` | keep-checkboxes in `PrepareView.tsx`, `POST /api/prep/review` |
| | `[tool_1 compose]` | `tool1BuildNetwork` (uses model_2 word embeddings), `POST /api/prep/build` |
| P2 Diverge Kansei words | `[tool_2 compose]` (start) | `mapStart` (server/tools/thinkingMap.ts), `POST /api/map/start` |
| | `[model_2 translate]` | `model2Embed` (cached in `state.textEmbeddings`), inside `POST /api/diverge` |
| | `[tool_1 match]` | `tool1RelatedWords` |
| | `[model_3 expand]~` | `model3Expand` (exactly five validated, de-duplicated words) |
| | `[tool_2 compose]` | `mapAddWords`; rendered by `ThinkingMapView.tsx` |
| | `[human select]` → loop | click a word node → “Diverge into 5 directions” (`IdeateView.tsx`) |
| P3 Translate a direction into features | `[human select]` kansei_path | click a word node; path = root→node (`wordPath`) |
| | `[tool_1 match]` | `tool1RecommendCars`, `POST /api/recommend` |
| | `[tool_2 compose]` | `mapAddImages(…, "recommended")` |
| | `[human select]` chosen_references | click image nodes / thumbnails |
| | `[model_4 extract]~` | `model4ExtractFeatures`, `POST /api/extract-features` |
| | `[tool_2 compose]` | `mapAddFeatures` |
| | `[human select]` + `[human modify]` | `FeatureList` checkboxes + inline shape/color/texture edits → `POST /api/candidate-features` |
| P4 Suggest prompts and generate | `[model_3 compose]~` | `model3ComposePrompt`, `POST /api/prompt/suggest` |
| | `[human modify]` | prompt textarea |
| | `[model_5 generate]~` | `model5Generate` (SVG, validated by rasterising, sanitised), `POST /api/generate` |
| | `[human select]` + `[tool_2 compose]` | choose a thumbnail → `POST /api/map/add-generated` |
| P5 Import an external reference | `[tool_2 compose]` | `POST /api/upload` → `externalGroupId` + `mapAddImages(…, "uploaded")` |
| | `[human select]` / `[model_4 extract]~` / `[tool_2 compose]` | same as P3 (`/api/extract-features`, stored as `importedFeatures`) |
| | `[human select]` | `POST /api/imported-selection` (fed into later prompt composition) |
| P6 Compare automobile images | `[human specify]` | mode buttons in `CompareView.tsx` |
| | `[model_6 translate]` | `model6Embed` (cached per image), `POST /api/compare` |
| | `[tool_3 translate]` | `pca2d` (server/tools/reduce.ts) |
| | `[human select]` | click a thumbnail → Inspect panel |
| P7 Inspect relevance and refine | `[human select]` | choose design + click prompt tokens (`RefineView.tsx`) |
| | `[tool_4 decompose]` | `tool4Decompose` (3×3 occlusion masks), `POST /api/relevance` |
| | `[model_6 translate]` | `model6Embed` (original + 9 masked + keyword, keyword added as extra axis) |
| | `[tool_4 evaluate]` | `tool4Evaluate` (similarity drop per masked patch) |
| | `[tool_4 translate]` | `tool4Heatmap` (SVG overlay) |
| | `[human modify]` → `[model_5 generate]~` loop | “Regenerate (new round)” → `POST /api/generate`; all rounds kept |
