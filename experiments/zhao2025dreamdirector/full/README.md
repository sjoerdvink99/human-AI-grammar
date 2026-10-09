# System X — therapist-led nightmare reprocessing

![Screenshot of the rebuilt app](screenshot.webp)

A web app built from `design.json`: a therapist and client record a nightmare, explore it, reshape it into a
positive dream with a language model (`model_1`), generate and refine dream images with a text-to-image model
(`model_2`), run a guided meditation, review emotions, and produce a picture book to revisit.

## Run

```bash
npm start            # http://localhost:5173 — uses the local `claude` CLI for every model step
npm run demo         # same app with deterministic mock models (no CLI calls)
npm test             # unit tests (validation, provider parsing, picture-book composition)
test/e2e.sh 5173     # walks all five processes through the HTTP API against a running server
node test/ui.mjs     # browser click-through (see header of the file)
```

Requires Node ≥ 20 and, for real model output, a logged-in `claude` CLI. No npm dependencies.
Env vars: `PORT`, `DATA_DIR` (default `./data`), `MODEL_1`, `MODEL_2` (passed to `claude --model`), `MOCK_MODELS=1`.

## Model provider

All model calls go through `callModel()` in `server/provider.js`, which spawns
`claude -p … --output-format json --json-schema <schema> --tools "" --no-session-persistence` with `CLAUDECODE`
removed from the environment and returns the validated structured output. Swap that one function to change provider.
`model_2` is a stand-in: Claude draws each image as a sanitised SVG (`generateImage()` in `server/operations.js`);
replace it with a real text-to-image API by returning an image file instead.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 Describe and understand | `[model_1 modify]~` nightmare_text → dream_scene | `condenseNightmare` (server/operations.js), `POST /condense`, `actions.analyse` (public/app.js) |
| 1 | `[model_1 extract]` → dream_elements* | `extractDreamElements`, `POST /extract` |
| 1 | `[human_2 select]` → selected_elements* | element chips, `PUT field/selected_elements` |
| 1 | `[human_2 select]` → initial_emotions* | emotion grid (`server/emotions.js`), `PUT field/initial_emotions` |
| 1 | `[human_1 specify]` → associations | textarea, `PUT field/associations` |
| 1 | `[human_1 specify]` → waking_triggers | textarea, `PUT field/waking_triggers` |
| 2 Reprocess and generate images | `[model_1 generate]~` → positive_suggestions* | `suggestPositiveChanges`, `POST /suggest` |
| 2 | `[human_2 select]` → selected_changes* | suggestion chips, `PUT field/selected_changes` |
| 2 | `[human_1 specify]` → reprocess_instruction | textarea, `PUT field/reprocess_instruction` |
| 2 | `[model_1 generate]~` → reprocessed_ending | `generateReprocessedEnding`, `POST /ending`, `actions.chain` |
| 2 | `[model_1 expand]~` → image_prompt | `expandImagePrompt`, `POST /image-prompt` |
| 2 | `[model_2 generate]~` → dream_images* (4) | `generateImage`, `startDreamImageRound` (server/server.js), `POST /images` |
| 3 Refine dream images (loop) | `[human_1 specify]` → image_feedback | feedback box, `actions.refine` |
| 3 | `[model_1 modify]~` image_prompt_1 → image_prompt_2 | `reviseImagePrompt`, `POST /refine` (prompt versions kept in `image_prompt[]`) |
| 3 | `[model_2 generate]~` → dream_images* (new round) | `startDreamImageRound`; rounds kept in `dream_images[]`, "Refine again" |
| 4 Meditate and review | `[human_2 select]` → chosen_dream_image | clickable gallery, `PUT field/chosen_dream_image` |
| 4 | `[model_1 generate]~` → meditation_text | `generateMeditation`, `POST /meditation` |
| 4 | `[human_1 evaluate]` → text_review | approve checkbox + notes, `PUT field/text_review` |
| 4 | `[human_1 generate]` → spoken_meditation | full-screen meditation view + MediaRecorder, `POST /audio` |
| 4 | `[human_2 select]` → review_emotions* | emotion grid, `PUT field/review_emotions` |
| 5 Picture book | `[model_1 decompose]~` → scene_segments* (4–7) | `decomposeScenes` |
| 5 | `[model_1 expand]~` → book_image_prompts* | `expandBookPrompts` |
| 5 | `[model_2 generate]~` → book_images* | `generateImage` in `runPictureBook` (server/server.js) |
| 5 | `[tool compose]` → picture_book | `composePictureBook` (server/compose.js) → `data/books/*.html` |

Session state (one JSON file per session) uses the design's identifiers as field names: see `emptySession()` in
`server/store.js`.
