# Dream Rescripting Studio

![Screenshot of the rebuilt app](screenshot.webp)

A web app implementing the Human-AI grammar design in `design.json` ("System X"): a **Dreamer** (`human_2`) and a
**Guide** (`human_1`) turn a nightmare into a rescripted dream, an illustration, a guided meditation the guide records,
and a picture book. Text steps are `model_1`; illustrations are `model_2` (SVG drawn by Claude).

## Run

Requires Node 20+ and the Claude Code CLI (`claude`) logged in. No API key needed.

```bash
npm install
npm run dev          # server on :8787, client on http://localhost:5173
# or
npm run build && npm start   # everything on http://localhost:8787
npm test             # unit tests
npm run typecheck
```

Optional env: `MODEL_1`, `MODEL_2` (passed as `--model` per role), `CLAUDE_BIN`, `PORT`.

All model calls go through `callModel()` in `server/llm.ts` (`claude -p --output-format json --json-schema …`,
`CLAUDECODE` removed from the environment). Swap the provider there; swap the image provider in `generateImage()` in `server/steps.ts`.

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| 1 | `[model_1 modify]~` nightmare_text → dream_scene | `modifyNightmareToScene` (server/steps.ts), `POST /api/dream-scene`, triggered in `src/steps/Process1.tsx` |
| 1 | `[model_1 extract]` → dream_elements* | `extractDreamElements` (grounded against the scene), `POST /api/dream-elements` |
| 1 | `[human_2 select]` → selected_elements* | element chips, `Process1.tsx` |
| 1 | `[human_2 select]` → initial_emotions* | `EmotionPicker` (src/components.tsx) |
| 1 | `[human_1 specify]` → associations | textarea, `Process1.tsx` |
| 1 | `[human_1 specify]` → waking_triggers | textarea, `Process1.tsx` |
| 2 | `[model_1 generate]~` → positive_suggestions* | `generatePositiveSuggestions`, `POST /api/positive-suggestions` |
| 2 | `[human_2 select]` → selected_changes* | selectable cards, `src/steps/Process2.tsx` |
| 2 | `[human_1 specify]` → reprocess_instruction | textarea, `Process2.tsx` |
| 2 | `[model_1 generate]~` → reprocessed_ending | `generateReprocessedEnding`, `POST /api/reprocessed-ending` |
| 2 | `[model_1 expand]~` → image_prompt | `expandImagePrompt`, `POST /api/image-prompt` |
| 2 | `[model_2 generate]~` → dream_images* | `generateDreamImages` → `generateImage`, `POST /api/dream-images` |
| 3 | `[human_1 specify]` → image_feedback | feedback field, `src/steps/Process3.tsx` |
| 3 | `[model_1 modify]~` → image_prompt_2 | `modifyImagePrompt`, `POST /api/image-prompt/modify` |
| 3 | `[model_2 generate]~` → dream_images* (loop) | `generateDreamImages`; every round and prompt version kept in `Session.imagePrompts` / `dreamImages[].round` |
| 4 | `[human_2 select]` → chosen_dream_image | gallery pick, `src/steps/Process4.tsx` |
| 4 | `[model_1 generate]~` → meditation_text | `generateMeditation`, `POST /api/meditation` |
| 4 | `[human_1 evaluate]` → text_review | approve / not suitable + notes, `Process4.tsx` |
| 4 | `[human_1 generate]` → spoken_meditation | `Recorder` (MediaRecorder, or upload), `Process4.tsx` |
| 4 | `[human_2 select]` → review_emotions* | `EmotionPicker`, `Process4.tsx` |
| 5 | `[model_1 decompose]~` → scene_segments* | `decomposeMeditation`, `POST /api/scene-segments` |
| 5 | `[model_1 expand]~` → book_image_prompts* | `expandBookPrompts`, `POST /api/book-image-prompts` |
| 5 | `[model_2 generate]~` → book_images* | `generateBookImages`, `POST /api/book-images` |
| 5 | `[tool compose]` → picture_book | `composePictureBook` (src/compose.ts) |

Representations are typed in `src/types.ts` (`Session`), each field commented with its design identifier.
