# System X — script co-writer

![Screenshot of the rebuilt app](screenshot.webp)

Turns a one-sentence log line into a full script in stages — title → characters → plot (scenes) →
locations → dialogue → script. Each stage is a model call conditioned on the earlier stages. You can
edit, regenerate or continue any stage. Implemented from the Human-AI grammar design in `design.json`.

## Run

```bash
npm start            # http://localhost:3000  (PORT=... to change)
npm test             # deterministic tool steps + output validation
npm run check        # syntax check
```

Requirements: Node ≥ 20 and a logged-in `claude` CLI on `PATH`. The app has no npm dependencies.
Environment: `CLAUDE_MODEL` (default `sonnet`), `MODEL_CONCURRENCY` (default 4), `MODEL_TIMEOUT_MS`, `CLAUDE_BIN`.

**Model provider.** Every model step goes through `callModel()` in `src/model.js`. It runs
`claude -p --output-format json --tools "" --system-prompt … --model …` with `CLAUDECODE` removed from the
environment. To use another provider, replace that one function.

## Layout

| File | Contents |
| --- | --- |
| `server.js` | static server + `POST /api/model/:op` |
| `src/model.js` | `callModel()`, the provider |
| `src/ops.js` | one system prompt + output validator per model operation, one retry on invalid output |
| `public/shared/tools.js` | the deterministic tool steps (compose, extract, match, modify) |
| `public/shared/promptSets.js` | `prompt_sets` (style packs → `prompt_prefixes`) |
| `public/app.js` | UI and application state (named after design identifiers), saved in `localStorage` |
| `scripts/walkthrough.mjs` | Playwright walkthrough of every process (optional, needs Playwright) |

## Design → code

| Process | Transformation | Code |
| --- | --- | --- |
| P1 | `[human select]` prompt_sets → prompt_prefixes | sidebar prompt-set cards; `selectPromptPrefixes` (tools.js) |
| P1 | `[tool compose]` → title_prompt | `composeTitlePrompt` |
| P1 | `[model generate]~` → title | op `generate_title` (ops.js) |
| P1 | `[tool compose]` → character_prompt | `composeCharacterPrompt` |
| P1 | `[model generate]~` → characters* | op `generate_characters` |
| P1 | `[tool compose]` → plot_prompt | `composePlotPrompt` |
| P1 | `[model generate]~` → scenes* | op `generate_scenes` |
| P1 | `[tool extract]` → location_names* | `extractLocationNames` |
| P1 | `[tool compose]` → location_prompts* | `composeLocationPrompt` |
| P1 | `[model generate]~` → locations* | op `generate_location` (one call per location, run in parallel) |
| P1 | `[tool match]` → scene_characters* | `matchSceneCharacters` |
| P1 | `[tool compose]` → dialogue_prompts* | `composeDialoguePrompt` |
| P1 | `[model generate]~` → dialogues* | op `generate_dialogue` (one call per scene, run in parallel) |
| P1 | `[tool compose]` → script | `composeScript`; orchestrated by `runPipeline` / `generateLocationsAndDialogue` (app.js) |
| P2 | `[model generate]~` title_prompt → title_candidates* | Title tab “Suggest alternative titles”, op `generate_title_candidates` |
| P2 | `[human select]` → title_selection, `[tool extract]` → title_2 | candidate list click; `extractTitle` |
| P3 | `[human specify]` character_regeneration_request | Characters tab: “Regenerate all characters” / “Add one more character” |
| P3 | `[model generate]~` → characters (loop) | op `generate_characters` with `params.request`; each round is kept, with ◀ ▶ to browse them |
| P4 | `[human modify]` characters → characters_2 | editable character cards (name, description, add, remove) |
| P4 | `[tool compose]` → plot_prompt_2, `[model generate]~` → scenes_2 | “Regenerate plot from these characters”; `composePlotPrompt` without title, op `generate_scenes` |
| P5 | `[human modify]` scenes → scenes_3 | Plot tab: editable scenes (place, plot element, beat, reorder, add, delete) |
| P5 | `[tool compose]` → plot_continuation_prompt, `[model expand]~` → scenes_4 | “Continue plot”; `composePlotContinuationPrompt`, op `expand_scenes` |
| P6 | `[human select]` location, `[human modify]` → locations_2 | Locations tab list + description editor |
| P7 | `[human select]` scene, `[human modify]` → dialogues_2 | Dialogue tab list + dialogue editor |
| P8 | `[human select]` → dialogue_selection, `[tool extract]` | Dialogue tab list; `extractDialogue` |
| P8 | `[tool compose]`, `[model expand]~`, `[tool modify]` → dialogues_3 | “Continue this dialogue”; `composeDialogueContinuationPrompt`, op `expand_dialogue`, `appendContinuation`, `replaceDialogue` |
| P9 | `[human modify]` log_line → log_line_2 | Script tab log-line field (same state as the sidebar field) |
| P10 | `[human modify]` script → script_2 | Script tab editor (“edited by hand” badge, “Recompose from stages”) |
