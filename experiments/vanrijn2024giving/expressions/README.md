# System X — robot voice studio

![Screenshot of the rebuilt app](screenshot.webp)

A web application implementing the Human-AI grammar design in `design.json` (9 processes): you create
voices for robot images with a slider loop, crowd-tag robots and voices, select attributes, run rating
studies, extract perceptual factors, and recommend voices by appearance or by a target perceptual profile.

## Run

Requirements: macOS (uses the `say` speech engine), Node ≥ 20, and the Claude Code CLI (`claude`) logged in.

```bash
npm install
npm start            # http://localhost:5173
npm test             # unit tests of all tool steps and model-output validation
npm run check        # syntax check of all server and client modules
```

Environment: `PORT`, `DATA_DIR` (default `./data`), `CLAUDE_MODEL` (passed as `--model`), `CLAUDE_BIN`,
`MODEL_TIMEOUT_MS`. `node scripts/walkthrough.mjs http://localhost:5173` exercises all nine processes
through the API with simulated participants. It makes real model calls, so point it at a server started
with a throwaway `DATA_DIR`.

All model calls go through `callModel()` in `server/model.js`, which runs `claude -p --output-format json`
with `CLAUDECODE` removed from the environment. Edit only that function to switch provider.

## Design → code

| Process | Step | Code |
| --- | --- | --- |
| 1 | `[tool_1 translate]` voice_configs → speaker_embeddings | `toEmbedding()` — `server/voice/translate.js` |
| 1 | `[model translate]~` speaker_embeddings + sentences → speech | `synthesizeSpeech()` / `planUtterances()` / `renderPlan()` — `server/voice/synthesize.js` |
| 1 | `[tool_1 modify]` speech → voices | `applyVoiceModification()` — `server/voice/dsp.js` |
| 1 | `[human select]` voices → slider_choices | slider + “Choose this position” — `public/views/create.js` |
| 1 | `[tool_2 compose]` slider_choices → voice_configs (loop) | `composeSliderChoice()` — `server/compose.js`; route `POST /api/voice-configs/:id/choose` |
| 2 / 3 | `[human assign]` → image_tags_1 / voice_tags_1 | Step 1 of `taggingView()` — `public/views/tagging.js` |
| 2 / 3 | `[human evaluate]` → tag_feedback_1 | Step 2 (stars and “doesn’t fit”) — same file |
| 2 / 3 | `[human assign]` → tags_2 | Step 3 — same file |
| 2 / 3 | `[tool_2 modify]` → tags_1 (loop: next item) | `mergeTags()` — `server/tags.js` |
| 4 | `[human select]` tags + literature_labels → attributes_1 | `attributesView()` — `public/views/attributes.js` |
| 5 / 6 | `[human evaluate]` → ratings_raw_1 | `ratingView()` — `public/views/rating.js` |
| 5 / 6 | `[tool_2 compose]` → image_ratings_1 / voice_ratings_1 | `aggregateRatings()` — `server/ratings.js` |
| 7 | `[tool_3 extract]` image_ratings_1 → perceptual_factors_1 | `extractFactors()` — `server/analysis.js`; view `public/views/factors.js` |
| 8 | `[human select]` → selected_robot_1 | robot gallery in `matchVisualView()` — `public/views/match.js` |
| 8 | `[tool_3 match]` → visual_voice_candidates_1 + visual_similarities_1 | `matchByVisual()` — `server/analysis.js` |
| 9 | `[human specify]` → target_profile_1 | factor sliders in `matchProfileView()` — `public/views/match.js` |
| 9 | `[tool_3 match]` → profile_voice_candidates_1 + profile_similarities_1 | `matchByProfile()` — `server/analysis.js` |

Shared state lives in `data/db.json` (`server/store.js`): `robot_images`, `sentences`, `voice_configs`
(the `voices` collection is derived from configs that have a chosen voice), `slider_choices`, `tags`,
`tag_feedback`, `literature_labels`, `attributes`, `ratings_raw`. Audio is stored in `data/audio/`
and images in `data/images/`.

See `PLAN.md` for the representation/transformation plan and `NOTES.md` for every decision the design left open.
