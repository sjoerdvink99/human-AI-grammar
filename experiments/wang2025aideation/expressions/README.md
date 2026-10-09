# Idea Studio

![Screenshot of the rebuilt app](screenshot.webp)

A visual ideation tool built from the Human-AI grammar design in [`design.json`](design.json) ("System X").
Write a design instruction (optionally with a starting image), set a few creative scores, get a gallery of
idea sketches, pick one, and develop it: search reference images by one of its keywords and blend one in, refine it
with an instruction, or generate the next scene.

## Run

Requirements: Node ≥ 20 and the Claude Code CLI (`claude`) logged in. No API key and no npm dependencies.

```bash
npm start            # http://localhost:5173  (PORT=… to change)
npm test             # unit + API tests with a mocked model (MOCK_MODEL=1)
npm run check        # syntax check of all sources
```

Environment overrides: `MODEL_1` … `MODEL_6` (model alias per role, default sonnet; model_3 haiku),
`MODEL_TIMEOUT_MS`, `CLAUDE_BIN`, `DATA_DIR`.

Every model step goes through `callModel()` in [`server/provider.js`](server/provider.js), which runs
`claude -p --output-format json --json-schema …` with `CLAUDECODE` removed from the environment. Replace that one
function to switch provider.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[model_2 generate]~` design_instruction + creative_scores → idea_descriptions* | `model2Generate` (server/models.js), `POST /api/generate`, `generateIdeas` (public/app.js) |
| 1,2,5,6,7 | `[model_3 extract]` descriptions* → keywords* | `model3Extract` + `validateKeywords`, `POST /api/extract`, `runBatch` |
| 1,2,5,6,7 | `[model_4 generate]~` descriptions + keywords → images* | `model4Generate` + `sanitizeSvg` (server/svg.js), `POST /api/visualize`, `drawItem` |
| 2 | `[model_1 translate]~` input_image → image_caption | `model1Translate`, `POST /api/upload` + `POST /api/caption {imageId}`, `generateFromImage` |
| 2 | `[model_2 generate]~` design_instruction + image_caption + creative_scores → image_idea_descriptions* | `model2Generate` with `imageCaption` |
| 3 | `[human select]` candidate → idea + idea_description + keywords* | `selectIdea` (click on a candidate card) |
| 4 | `[human select]` keyword → search_keyword | `selectKeyword` (click on a keyword chip of the current idea) |
| 4 | `[tool execute]` search_keyword → reference_images* | `searchReferenceImages` (server/tools.js, Wikimedia Commons), `GET /api/search` |
| 5 | `[human select]` reference_image | `blendReference` (click on a reference thumbnail) |
| 5 | `[model_1 translate]~` reference_image → reference_caption | `downloadReference` + `model1Translate`, `POST /api/caption {referenceUrl}` |
| 5 | `[model_5 modify]~` idea_description + search_keyword + reference_caption + creative_scores → combined_descriptions* | `model5Modify`, `POST /api/combine` |
| 5 | `[human select]` combined image → back to the idea (loop) | `selectIdea` (keyword + references kept; previous idea kept in history) |
| 6 | `[human specify]` refinement_instruction | Refine form, `refineIdea` |
| 6 | `[model_6 modify]~` idea_description + refinement_instruction + creative_scores → instruction_refined_descriptions* | `model6Modify`, `POST /api/refine` |
| 6 | `[human select]` refined image → back to the idea (loop) | `selectIdea` |
| 7 | `[human specify]` next_scene_instruction | Next-scene form, `nextScene` |
| 7 | `[model_2 generate]~` idea_description + next_scene_instruction + creative_scores → next_idea_descriptions* | `model2Generate` with `nextSceneInstruction` |

See [PLAN.md](PLAN.md) for the representation table and [NOTES.md](NOTES.md) for every decision the design left open.
