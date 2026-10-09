# System X — financial data-video studio

![Screenshot of the rebuilt app](screenshot.webp)

An authoring tool that turns fragmented corporate-financial news and financial data into illustrated, annotated,
narrated data videos. Built from `design.json` (Human-AI grammar design). See `PLAN.md` for the plan and
`NOTES.md` for every decision the design left open.

## Run

Requirements: Node 20+, the Claude Code CLI (`claude`) logged in, macOS `say` for narration (optional; otherwise
narration is silent with estimated timings), a Chromium-based browser for video export (MediaRecorder WebM).

```bash
npm install
npm run dev        # API on :3001, UI on http://localhost:5173
npm test           # unit tests for the deterministic tools
npm run typecheck
npm run build && npm start   # production: UI served by the API server on :3001
```

Environment variables: `LLM_MODEL` (model alias passed to `claude --model`), `CLAUDE_BIN`, `IMAGE_PROVIDER`
(only `llm-svg` built in), `TTS_VOICE` (macOS voice), `SEC_USER_AGENT`, `PORT`.

Try it offline-ish: *Narrative → Load sample news → Construct narrative*, then *Data → Use my table → Load sample table*
(the sample company and figures are fictional). For real companies, *Match automatically (SEC EDGAR)* uses the ticker
from the script.

## Swappable providers

| Actor in design | Function | File |
| --- | --- | --- |
| model_1 large language model | `callLLM()` / `callLLMJson()` — `claude -p --output-format json`, `CLAUDECODE` removed | `server/llm.ts` |
| model_2 diffusion model | `generateImage()` — default asks the LLM for an SVG illustration | `server/imageGen.ts` |
| model_3 saliency model | `computeSaliency()` — frequency-tuned saliency | `web/src/lib/saliency.ts` |
| tool_4 speech | `synthesize()` — macOS `say` + estimated word timings | `server/tts.ts` |

## Design → code

| Process | Transformation | Implementation |
| --- | --- | --- |
| 1 Construct financial narrative | `[model_1 decompose]` | `decompose()` `server/narrative.ts`, `POST /api/narrative/decompose` |
| | `[tool_1 match]` | `VectorIndex.search()` `server/vectorIndex.ts`, `POST /api/narrative/match` |
| | `[model_1 assign]` | `assign()` `server/narrative.ts` (attribute set enforced in code) |
| | `[model_1 compose]~` sections | `composeSections()` `server/narrative.ts` |
| | `[model_1 compose]~` script | `composeScript()` `server/narrative.ts`; UI `web/src/views/NarrativeView.tsx` |
| 2 Correct narrative script | `[human modify]` | script editor in `NarrativeView.tsx` (script_1 kept, *Revert to generated*) |
| 3 Generate coherent news illustrations | `[human specify]` | image-style form in `web/src/views/IllustrationView.tsx` |
| | `[model_1 generate]~` | `generateMetaphor()` `server/illustrations.ts` |
| | `[model_1 expand]~` | `expandPrompts()` `server/illustrations.ts` |
| | `[model_2 generate]~` | `generateImage()` `server/imageGen.ts` |
| 4 Regenerate a news illustration | `[human select]` / `[human modify]` / `[model_2 generate]~` | gallery selection + prompt editor + *Generate replacement* in `IllustrationView.tsx` (history kept) |
| 5 Match financial data automatically | `[human specify]` / `[tool_2 match]` | time-range form in `web/src/views/DataView.tsx`; `matchFinancialData()` `server/financialData.ts` |
| 6 Filter a supplied financial table | `[human specify]` / `[model_1 select]` | upload + time range in `DataView.tsx`; `filterTable()` `server/tableFilter.ts` |
| 7 Generate and render styled charts | `[model_1 generate]~` / `[tool_3 evaluate]` | `generateChartSpec()` / `validateSpec()` `server/chartSpec.ts` (repair once, template fallback); auto-triggered in `web/src/pipeline.tsx` |
| | `[tool_3 execute]` | `renderChart()` `web/src/lib/chart.ts`; shown in `web/src/views/ChartView.tsx` |
| 8 Revise financial evidence and chart settings | `[human modify]` / `[tool_3 execute]` | `RevisePanel` in `ChartView.tsx`; `applyChartSettings()` + `renderChart()` |
| 9 Generate narration-linked chart animations | `[model_1 generate]~` | `generateAnimationPlans()` `server/animationPlan.ts`; auto-triggered in `pipeline.tsx` |
| | `[tool_3 translate]` | scenegraph extraction in `renderChart()` `web/src/lib/chart.ts` |
| | `[tool_5 match]` | `bindAnimations()` `web/src/lib/animation.ts` |
| | `[tool_4 translate]` | `synthesize()` `server/tts.ts`, `POST /api/tts` |
| | `[tool_5 execute]` | `drawChartFrame()` `animation.ts`; `AnimatedChart` in `ChartView.tsx` |
| 10 Adjust annotations and animation effects | `[human modify]` / `[tool_4 translate]` / `[tool_5 execute]` | `PlanEditor` in `ChartView.tsx` → `renarrate()` `pipeline.tsx` |
| 11 Lay out narrative clips | `[model_3 extract]` | `computeSaliency()` `web/src/lib/saliency.ts` |
| | `[tool_6 extract]` | `extractSalientRegion()` `web/src/lib/layout.ts` |
| | `[tool_6 select]` | `selectNarrativeLayout()` `layout.ts` |
| | `[tool_7 compose]` | `composeNarrativeClip()` `web/src/lib/video.ts`; `web/src/views/LayoutView.tsx` |
| 12 Lay out visualization clips | `[model_3 extract]` / `[tool_6 select]` / `[tool_7 compose]` | `computeSaliency()`, `optimizeAnnotationLayout()` `layout.ts`, `composeVisualizationClip()` `video.ts` |
| 13 Compose and export financial data video | `[tool_7 compose]` | `MontagePlayer` (preview + MediaRecorder export) `video.ts`; `web/src/views/ExportView.tsx` |

Representation types live in `shared/types.ts` and the project state in `web/src/store.tsx`, one field per identifier.
