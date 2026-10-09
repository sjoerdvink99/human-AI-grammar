# System X — hierarchical script writer

![Screenshot of the rebuilt app](screenshot.webp)

This app is built from `design.json`, a Human-AI grammar design. You write a log line, and the app builds a script one level at a time: title → characters → plot outline → location descriptions → scene dialogue → script. You can regenerate, continue, or edit each level by hand.

## Run

Requirements: Python 3.9+ and the `claude` CLI (Claude Code), logged in. There are no other dependencies.

```bash
python3 server/app.py            # http://localhost:8765
CLAUDE_MODEL=haiku python3 server/app.py   # optional: faster model
PORT=9000 python3 server/app.py
```

Tests (deterministic tool steps and output validation):

```bash
python3 -m unittest discover -s tests
```

## Model provider

Every model step goes through `call_model(prompt, system)` in `server/model.py`. It runs `claude -p --output-format json --tools "" --system-prompt …` with `CLAUDECODE` removed from the environment. To use a different provider, replace that one function.

## Layout

| file | contents |
|---|---|
| `server/app.py` | HTTP server and one route per transformation group |
| `server/hierarchy.py` | deterministic `[tool …]` steps: compose prompts, extract, match, assemble the script |
| `server/generation.py` | `[model …]~` steps with validation of the outputs (JSON parsing, required fields, one retry) |
| `server/model.py` | the provider boundary (`call_model`) |
| `server/prompt_sets.json` | `prompt_sets`: three few-shot sets (drama, sci-fi, comedy) |
| `static/app.js` | UI and session state (names follow the design's identifiers), saved in `localStorage` |

## Design → code

| process | transformation | code |
|---|---|---|
| 1 | `[human select]` prompt set → `prompt_prefixes` | prompt set radio cards, `viewLogline` (app.js) |
| 1 | `[tool compose]` → `title_prompt` | `hierarchy.compose_title_prompt` via `POST /api/title` |
| 1 | `[model generate]~` → `title` | `generation.generate_title` |
| 1 | `[tool compose]` → `character_prompt` | `hierarchy.compose_character_prompt` via `POST /api/characters` |
| 1 | `[model generate]~` → `characters*` | `generation.generate_characters` |
| 1 | `[tool compose]` → `plot_prompt` | `hierarchy.compose_plot_prompt` via `POST /api/plot` |
| 1 | `[model generate]~` → `scenes*` | `generation.generate_scenes` |
| 1 | `[tool extract]` → `location_names*` | `hierarchy.extract_location_names` via `POST /api/locations` |
| 1 | `[tool compose]` → `location_prompts*` | `hierarchy.compose_location_prompts` |
| 1 | `[model generate]~` → `locations*` | `generation.generate_locations` (parallel) |
| 1 | `[tool match]` → `scene_characters*` | `hierarchy.match_scene_characters` via `POST /api/dialogues` |
| 1 | `[tool compose]` → `dialogue_prompts*` | `hierarchy.compose_dialogue_prompts` |
| 1 | `[model generate]~` → `dialogues*` | `generation.generate_dialogues` (parallel) |
| 1 | `[tool compose]` → `script` | `hierarchy.compose_script` via `POST /api/script` |
| 1 | the whole chain | "Generate full script" → `runAll` (app.js) |
| 2 | `[model generate]~` → `title_candidates*` | "Generate alternative titles" → `POST /api/title/alternatives` (3 calls with the same prompt) |
| 2 | `[human select]` + `[tool extract]` → `title_2` | radio list + "Use selected title" → `useSelectedTitle` |
| 3 | `[human specify]` regeneration request, `[model generate]~` (loop) | "Regenerate characters" → `POST /api/characters/regenerate`; earlier suggestions can be browsed with ‹ › |
| 4 | `[human modify]` characters | editable character cards (edit, ✕ remove, + add) |
| 4 | `[tool compose]` `plot_prompt_2`, `[model generate]~` `scenes_2` | "Generate plot from these characters" → `POST /api/plot` |
| 5 | `[human modify]` scenes | editable scene cards |
| 5 | `[tool compose]` + `[model expand]~` | "Continue plot" → `hierarchy.compose_plot_continuation_prompt`, `generation.expand_scenes` |
| 6 | `[human select]` + `[human modify]` location | location list + description editor (`viewLocations`) |
| 7 | `[human select]` + `[human modify]` dialogue | scene list + dialogue editor (`viewDialogue`) |
| 8 | `[human select]`, `[tool extract]`, `[tool compose]`, `[model expand]~`, `[tool modify]` | "Continue dialogue" → `r_dialogue_continue` (app.py), `compose_dialogue_continuation_prompt`, `expand_dialogue` |
| 9 | `[human modify]` log line | log line field (versions listed and restorable); regenerating starts from the new version |
| 10 | `[human modify]` script | editable script textarea, plus "Download .txt" |
