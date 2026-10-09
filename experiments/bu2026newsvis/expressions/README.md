# System X — financial data-video studio

![Screenshot of the rebuilt app](screenshot.webp)

An implementation of the Human-AI grammar design in [`design.json`](design.json): financial source text is turned into a
narrated **data video** — a script, illustrations, a chart, an animated narrated chart, saliency-aware layouts, and the
composed video.

## Run

Requirements: Node 20+, the `claude` CLI (logged in), macOS `say` for narration (optional — falls back to silent, timed segments).

```bash
npm install
npm run dev        # API on :8787, UI on http://localhost:5173
npm test           # unit tests for the deterministic tool steps
npm run build      # type check + production bundle
npm start          # serve the built app + API on :8787
```

Environment: `MODEL_1`, `MODEL_2`, `MODEL_3` choose a `--model` per model role (optional); `PORT` sets the API port.

The UI is one page with five tabs that follow the pipeline:
**1 Script → 2 Illustrations → 3 Chart → 4 Animation → 5 Video.** Project state is autosaved in the browser
(localStorage); narration audio lives in `server/audio/`.

## Model provider

Every model step goes through `callModel()` in [`server/llm.ts`](server/llm.ts), which runs
`claude -p --output-format json --json-schema <schema>` with `CLAUDECODE` removed from the environment and tools disabled.
Swap that one function to change provider.

- `model_1` — text LLM.
- `model_2` — image generator. No image model was available, so Claude draws each illustration as SVG.
- `model_3` — saliency model. Emulated: Claude predicts a 6×8 saliency grid from the SVG markup.

## Design → code map

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[model_1 decompose]` source_fragments → semantic_chunks | `POST /api/decompose` — `server/routes.ts` |
| 1 | `[tool_1 match]` chunks × financial_knowledge → knowledge_matches | `matchKnowledge()` (TF-IDF cosine) — `server/tools.ts`; knowledge base `server/knowledge.ts` |
| 1 | `[model_1 assign]` → attribute_labels | `POST /api/assign` (enum enforced in code) |
| 1 | `[model_1 compose]~` → narrative_sections | `POST /api/compose-sections` |
| 1 | `[model_1 compose]~` → script_1 | `POST /api/compose-script` + `validateScript()` — `server/validate.ts` |
| 2 | `[human modify]` script_1 → script_2 | `ScriptEditor` — `client/src/panels/ScriptPanel.tsx` (versions kept) |
| 3 | `[human specify]` image_settings | settings form — `client/src/panels/IllustrationPanel.tsx` |
| 3 | `[model_1 generate]~` → visual_metaphor | `POST /api/visual-metaphor` |
| 3 | `[model_1 expand]~` → image_prompts* | `POST /api/image-prompts` (one per section, enforced) |
| 3 | `[model_2 generate]~` → illustrations* | `POST /api/illustrate` + `sanitizeSvg()` |
| 4 | `[human select]` / `[human modify]` / `[model_2 generate]~` → replacement_illustration | `IllustrationEditor` — `IllustrationPanel.tsx` (history + restore) |
| 5 | `[human specify]` time_range, `[tool_2 match]` → chart_data | month inputs; `matchDataset()` — `server/datasets.ts` |
| 6 | `[human specify]` time_range, `[model_1 select]` → chart_data | CSV upload (`client/src/tools/csv.ts`); `POST /api/select-data` + `applySelection()` |
| 7 | `[model_1 generate]~` → vega_spec | `POST /api/vega-spec` |
| 7 | `[tool_3 evaluate]` → spec_check | `checkSpec()` — `client/src/tools/vega.ts` |
| 7 | `[tool_3 execute]` → chart_1 | `renderChart()` — `vega.ts`, shown by `ChartPlayer` |
| 8 | `[human modify]` chart_data + chart_settings, `[tool_3 execute]` → chart_2 | `ChartEditor` — `client/src/panels/ChartPanel.tsx` |
| 9 | `[model_1 generate]~` → animation_plans* | `POST /api/animation-plans` (effects enum enforced) |
| 9 | `[tool_3 translate]` → scenegraph | `extractScenegraph()` — `client/src/tools/scenegraph.ts` |
| 9 | `[tool_5 match]` → bound_animations* | `bindAnimations()` — `client/src/tools/animation.ts` |
| 9, 10 | `[tool_4 translate]` → narration_segments* + word_timings* | `POST /api/tts` — `server/tts.ts` (macOS `say`) |
| 9, 10 | `[tool_5 execute]` → animated_chart | `ChartPlayer` + `applyEffect()` — `client/src/components/ChartPlayer.tsx` |
| 10 | `[human modify]` animation_plans_1 → _2 | `PlanEditor` — `client/src/panels/AnimationPanel.tsx` |
| 11, 12 | `[model_3 extract]` → saliency_maps* / chart_saliency | `POST /api/saliency` |
| 11 | `[tool_6 extract]` → salient_regions* | `extractRegions()` — `client/src/tools/layout.ts` |
| 11 | `[tool_6 select]` → narrative_layouts* | `selectNarrativeLayout()` — `layout.ts` |
| 12 | `[tool_6 select]` → annotation_layouts* | `selectAnnotationLayout()` — `layout.ts` |
| 11, 12, 13 | `[tool_7 compose]` → narrative_clips*, visualization_clips*, data_video | `composeNarrativeClips/VisualizationClips/Video()` — `client/src/tools/compose.ts`; played by `VideoPlayer` in `client/src/panels/VideoPanel.tsx` |

State fields in [`client/src/store.ts`](client/src/store.ts) and types in [`shared/types.ts`](shared/types.ts) use the
design's identifiers, without the version suffix.
