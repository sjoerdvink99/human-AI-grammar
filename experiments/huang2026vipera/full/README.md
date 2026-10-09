# System X — interactive auditing of text-to-image models

![Screenshot of the rebuilt app](screenshot.webp)

Built from `design.json` (Human-AI grammar design). An auditor generates images for a prompt, gets an automatically
extracted scene graph, adds criteria that a model labels across all images (stacked bar charts inside the graph),
receives AI-guided suggestions, compares counterfactual prompts, corrects labels, and exports an evidence-backed report.

## Run

```bash
npm install
npm start            # http://localhost:3000
npm test             # unit tests for the deterministic tool_1 steps
```

Requirements: Node 20+, and the Claude Code CLI (`claude`) logged in. Every model call runs
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment, through the single
function `callModel()` in `server/model.js` — replace that function to switch provider.

Environment variables: `PORT`, `DATA_DIR` (default `./data`), `MODEL_EXTRACT` (model_2, default `sonnet`),
`MODEL_LABEL` (model_3, `haiku`), `MODEL_AUDITOR` (model_4, `sonnet`), `MODEL_WRITER` (model_5, `sonnet`),
`MODEL_CONCURRENCY` (4), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`.

**Note on model_1 (text-to-image):** no image API is available, so images are SVG illustrations drawn by Claude
(the "image model" menu picks the Claude model size). Swap `generateImage()` in `server/models.js` for a real diffusion
API to audit an actual text-to-image model.

## Layout

- **Left** — process 1 form (prompt, image count, model), then one gallery per prompt (P1, P2 …). “S” marks images sampled
  for the scene graph, ★ bookmarks an image, a click opens the label editor (process 7).
- **Centre** — the scene graph (D3 tree: prompt → object → attribute) with stacked bar charts embedded in labeled
  attribute nodes; one bar per prompt branch. Below it, the inspector for the selected node.
- **Right** — tabs for AI guidance (processes 3–4), prompt variations (process 5) and the report (process 8).

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 Generate images & scene graph | `[model_1 generate]~` | `generateImage` — server/models.js; driven by `runGenerate` — server/pipeline.js |
| | `[tool_1 select]` | `sampleImages` — server/tools.js |
| | `[model_2 extract]~` | `extractSceneGraph` — server/models.js |
| | `[tool_1 compose]` | `mergeSceneGraphs` — server/tools.js |
| | `[tool_1 modify]` | `pruneSceneGraph`, `buildPromptBranch` — server/tools.js |
| 2 Define & evaluate criterion | `[human specify]` | `openCriterionForm` — public/app.js |
| | `[tool_1 modify]` | `addCriterionNode` — server/tools.js (`runAddCriterion`) |
| | `[tool_1 extract]` | `extractPartialSchema` — server/tools.js |
| | `[model_3 assign]` | `assignLabel` (+ `validateLabel`) — server/models.js, server/tools.js |
| | `[tool_1 compose]` | `countLabels` — server/tools.js (served as `charts` in `/api/state`) |
| | `[tool_2 translate]` | `drawStackedBar` / `drawGraph` — public/charts.js (D3) |
| 3 AI-guided suggestions | `[model_4 generate]~` topics | `suggestTopics` — server/models.js (`runTopics`) |
| | `[human select]` topic | topic chips — `renderGuidance` in public/app.js |
| | `[model_4 generate]~` criteria + comparison images | `suggestCriteria` — server/models.js (`runSuggestCriteria`) |
| | `[model_4 evaluate]` | `rateSuggestions` — server/models.js |
| | `[tool_1 select]` | `filterByConfidence` (threshold 0.6) — server/tools.js |
| 4 Apply suggested criterion | `[human select]` | “Apply” on a suggestion card — public/app.js |
| | `[tool_1 modify]`, `extract`, `[model_3 assign]`, `compose`, `[tool_2 translate]` | `runApplySuggestion` (+ `ensureObject`) — server/pipeline.js; same functions as process 2 |
| 5 Prompt variation | `[model_4 generate]~` | `suggestPrompts` (+ `isWordSwap` validation) — server/models.js |
| | `[human select]` | “Generate & compare” — `renderPrompts` in public/app.js |
| | `[model_1 generate]~` | `generateImage` via `runPromptVariation` — server/pipeline.js |
| | `[tool_1 expand]` | `duplicateCriteria` — server/tools.js |
| | `[model_3 assign]`, `compose`, `translate` | `labelNode`, `countLabels`, `drawStackedBar` (bars per prompt) |
| 6 Revise & relabel | `[human modify]` | `openEditForm` → `PATCH /api/nodes/:id` → `modifyNode` — server/pipeline.js |
| | `[human select]` | “Relabel affected / all” dialog; `affectedImages` — server/tools.js |
| | `extract`, `[model_3 assign]`, `compose`, `translate` | `runRelabel` → `labelNode` — server/pipeline.js |
| 7 Correct labels | `[human modify]` | `openLabelEditor` — public/app.js → `correctLabel` — server/pipeline.js |
| 8 Report | `[human select]` bookmarks | ★ on images, “Bookmark chart” — public/app.js → `addBookmark` |
| | `[human specify]` notes & comments | `renderReport` — public/app.js |
| | `[model_5 expand]~` | `completeNotes` — server/models.js (`runCompleteNotes`) |
| | `[human select]` completion | Accept / Dismiss — `POST /api/notes/completion` |
| | `[tool_1 compose]` | `composeReport` — server/report.js (`GET /api/report`, HTML download) |

Representation types and files are listed in `PLAN.md`; design-left-open decisions are in `NOTES.md`.
