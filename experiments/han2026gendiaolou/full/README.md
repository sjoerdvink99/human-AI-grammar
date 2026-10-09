# Diaolou Heritage Studio

![Screenshot of the rebuilt app](screenshot.webp)

A visitor-facing web app with two modules, built from `design.json` ("System X"):

- **Knowledge Module**: explore Background / Historical Reconstruction / Speculative Futures sections, an architectural taxonomy, and a historical persona (Fong Kam-tong) who narrates the sections and answers questions.
- **GenAI Module**: choose a theme and visual presets, describe a scene, review a heritage-grounded prompt that has been checked against authenticity guardrails, generate four images from a base Diaolou rendering, refine, and save.

## Run

```bash
npm install
npm start            # http://localhost:3000  (PORT=… to change)
npm test
```

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) logged in. Every model step runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment (`server/llm.js`). Optional env: `CLAUDE_MODEL`, `CLAUDE_BIN`, `MODEL_TIMEOUT_MS`.

Image generation (model_2) uses an SVG layer-compositing provider because no image model is available (`server/imageModel.js`). Generating four images takes about 1–2 minutes. To use a real img2img backend, replace `modifyImage()`.

`node scripts/make-assets.mjs` regenerates the base rendering and the section background scenes.

## Design → code map

| Process | Transformation | Implementation |
|---|---|---|
| 1 Explore Heritage Knowledge | `[human select]` section | section tabs / scene cards, `openSection()` in `public/app.js` |
| | `[tool_1 select]` section_content + historical_scene | `selectSection()` in `server/pipeline.js` (`POST /api/section`) |
| | `[model_1 generate]~` narration | `narrateSection()` in `server/pipeline.js` (`POST /api/narrate`); "Tell it again" regenerates |
| 2 Ask Historical Persona | `[human specify]` question | persona chat form `#askForm` |
| | `[model_1 generate]~` answer | `answerQuestion()` (`POST /api/ask`) |
| 3 Create and Refine Heritage Scenes | `[human select]` scene_settings | theme cards and preset chips, `renderSettings()` |
| | `[human specify]` idea | `#ideaInput` |
| | `[model_1 match]` category_descriptions | `matchCategories()` (`POST /api/scaffold/match`); ids validated against heritage_knowledge |
| | `[model_1 expand]~` draft_prompt | `expandPrompt()` (`POST /api/scaffold/expand`) |
| | `[model_1 modify]~` prompt | `applyAuthenticityRules()` (`POST /api/scaffold/constrain`); forbidden terms enforced in `server/validate.js` |
| | `[human select]` confirmation | "Accept prompt & generate" button (`#acceptBtn`) |
| | `[tool_2 compose]` synthesis_request | `composeSynthesisWorkflow()` (`POST /api/synthesis/compose`), shown as a node chain |
| | `[model_2 modify]~` images ×4 | `modifyImage()` in `server/imageModel.js` (`POST /api/synthesis/image`, one call per image) |
| | `[human modify]` → back to idea (loop) | "Revise idea & try again" (`#reviseBtn`); earlier rounds kept under "Earlier rounds" |
| 4 Edit and Revalidate Prompt | `[human modify]` prompt_1 → prompt_2 | editable `#promptInput` |
| | `[model_1 modify]~` prompt_2 → prompt_1 (loop) | "Re-check my edit against guardrails" → `applyAuthenticityRules(…, {visitorEdited:true})`; accepting is blocked until the edit is checked; versions listed |
| 5 Select and Save Image | `[human select]` saved_image | click a tile (or an earlier-round thumbnail), "Save selected image" → `POST /api/saved` → `data/saved/`; "Saved images" tab |

Representations: `heritage_knowledge`, `heritage_taxonomy`, `historical_scenes`, `authenticity_rules` and the theme/preset sets are in `server/content.js`. `diaolou_rendering` and the scenes are in `public/assets/`. Client state in `public/app.js` uses the design identifiers (`section`, `sceneSettings`, `idea`, `categoryDescriptions`, `draftPrompt`, `prompt`, `synthesisRequest`, `images`, `selectedImage`).
