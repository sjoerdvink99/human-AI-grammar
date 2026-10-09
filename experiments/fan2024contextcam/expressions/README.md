# System X — context-aware painting companion

![Screenshot of the rebuilt app](screenshot.webp)

A runnable web app implemented from the Human-AI grammar design in [`design.json`](design.json). See [PLAN.md](PLAN.md) for the plan and [NOTES.md](NOTES.md) for decisions the design left open.

## Run

```bash
npm start          # http://localhost:5173 — every model step calls the local `claude -p` CLI
npm run mock       # same UI with a deterministic mock provider (no CLI calls)
npm test           # node:test, mock provider
npm run check      # syntax check
```

Requirements: Node ≥ 20 and the Claude Code CLI on `PATH`. There are no npm dependencies.
Optional environment variables: `PORT`, `MODEL_1` … `MODEL_8` (per-role `--model` override), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `DATA_DIR`.

## Model provider

All model steps go through `callModel()` in [`server/provider.js`](server/provider.js). It spawns `claude -p --output-format json --system-prompt …` with `CLAUDECODE` removed from the environment. To swap providers, replace that one function.

Steps that need vision (looking at an uploaded photo) run the CLI with only the `Read` tool enabled, in the uploads directory. All other steps run with no tools.

The design's image generation and editing models (model_6, model_7) are realised as **SVG painting**, because no image model is available. Photo edits are SVG compositions: the original photo plus model-written filters and overlays.

## Design → code map

| Process | Transformation | Code |
|---|---|---|
| 1 | `[tool_1 extract]` request → context | `tool1Extract` — server/tools.js; route `p1/tool1_extract` |
| 1 | `[model_1 assign]` → standard_vector + vice_vector | `model1Assign` — server/pipeline.js |
| 1 | `[model_1 select]` → selected_context + alternate_context | `model1Select` — server/pipeline.js |
| 1 | `[model_2 generate]~` → themes* | `model2GenerateThemes` — server/pipeline.js; theme cards in public/app.js |
| 2 | `[human select]` → topic | `pickTheme` — public/app.js |
| 2 | `[model_2 expand]~` → topic_idea | `model2ExpandTopic` |
| 2 | `[model_3 expand]~` → image_ideation | `model3ExpandIdeation` |
| 2 | `[human specify]` → paint_request | “Your painting request” field, `paint()` — public/app.js |
| 2 | `[model_4 translate]~` → positive/negative prompt | `model4TranslatePrompts` |
| 2 | `[model_6 generate]~` → image | `model6GenerateImage` (SVG); stored by `createImage` — server/store.js |
| 2 | `[model_8 translate]~` → image_caption | `model8Caption` |
| 3 | `[human specify]` → edit_instruction | “Edit painting” field, `edit()` — public/app.js |
| 3 | `[model_3 expand]~` → revision_idea | `model3ExpandRevision` |
| 3 | `[model_4 select]` → editing_model | `model4SelectEditor` (validated against `EDITING_MODELS`) |
| 3 | `[model_4 translate]~` → edit_prompt | `model4TranslateEdit` |
| 3 | `[model_7 modify]~` → image (loop) | `model7Modify`; new version via `addImageVersion`; version strip + restore |
| 4 | `[human specify]` → advice_request | “Ask for advice” field, `advice()` |
| 4 | `[model_3 generate]~` → suggestions* | `model3Advice` |
| 5 | `[tool_1 extract]` photo + request → context_2 | `tool1Extract` with photo stats (measured in the browser by `photoStats`) |
| 5 | `[model_8 translate]~` → photo_description | `model8DescribePhoto` (vision via Read tool) |
| 5 | `[model_1 assign]` / `[model_1 select]` | `model1Assign`, `model1Select({withAlternate:false})` |
| 5 | `[model_2 generate]~` → photo_suggestions* | `model2GenerateThemes({mode:'photo'})` |
| 5 | `[human select]` → photo_topic | `pickPhotoTopic` — public/app.js |
| 5 | `[model_3 expand]~` → photo_ideation | `model3ExpandPhotoIdeation` |
| 5 | `[model_4 select]` / `[model_4 translate]~` | `model4SelectEditor`, `model4TranslateEdit` |
| 5 | `[model_7 modify]~` → photo_edit | `model7ModifyPhoto` + data-URI composition in route `p5/model7_modify` |
| 6 | `[model_5 extract]~` conversation_history → preferences | `model5ExtractPreferences`; history from `renderHistory` — server/store.js |
| 7 | `[tool_1 extract]` → future_context | `tool1Extract`; route `p7/tool1_extract` |
| 7 | `[model_1 select]` → future_selected_context | `model1SelectWithPreferences` |
| 7 | `[model_2 generate]~` → future_themes* | `model2GenerateThemes` |
| 7 | `[human select]` → future_topic | `pickFutureTopic` — public/app.js |
| 7 | `[model_3 expand]~` → future_ideation | `model3ExpandFutureIdeation` |

The trace panel at the bottom of the UI lists each transformation as it runs, labelled with its grammar name.
