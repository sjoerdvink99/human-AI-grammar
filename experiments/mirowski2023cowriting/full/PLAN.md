# PLAN — System X (hierarchical script generation)

Design: `design.json` (10 processes, no references, no images, no representation descriptions).
The repository was empty, so the plan proposes a minimal stack and takes the recommended defaults without waiting.

## Stack (default taken)

- **Backend**: Python 3 standard library only (`http.server`, `ThreadingHTTPServer`, `concurrent.futures`, `subprocess`). This matches the design's "tool = Python-based hierarchical generation and text editing system" and needs no installs.
- **Model provider**: one function, `call_model(prompt, system)` in `server/model.py`. It runs `claude -p --output-format json` with `CLAUDECODE` removed from the environment. Swapping the provider means changing only that function.
- **Frontend**: one static page (`static/index.html`, `static/app.js`, `static/style.css`) in vanilla JS with no build step.
- **Persistence**: the browser holds the whole session state and saves it to `localStorage`. The backend is stateless.
- **Run**: `python3 server/app.py`, then open http://localhost:8765.

## Representations

The design gives no descriptions, so these are inferred from the goal.

| id | type | contents | file |
|---|---|---|---|
| log_line | `string` (versions kept: log_line_1 → log_line_2) | one-sentence premise written by the writer | app.js `state.log_line`, `state.log_line_history` |
| prompt_sets | `PromptSet[]` | named few-shot sets: `{id, name, prefixes:{title, characters, plot, location, dialogue}}` | `server/prompt_sets.json` |
| prompt_prefixes | `string[]` (5) | the few-shot prefixes of the chosen set, one per level | `state.prompt_prefixes` |
| title_prompt | `string` | prefix + log line + `Title:` cue | `compose_title_prompt` in `server/hierarchy.py` |
| title | `string` | generated title | `state.title` |
| title_candidates | `string[]` | alternatives generated from the same title prompt | `state.title_candidates` |
| title_selection | index into candidates | | UI radio choice |
| character_prompt | `string` | prefix + log line + title | `compose_character_prompt` |
| characters | `{name, description}[]` | validated JSON, 2–8 items, names unique | `state.characters` (+ `character_suggestions` history) |
| character_regeneration_request | categorical: `regenerate` | button press | UI |
| plot_prompt | `string` | prefix + log line + title + character list | `compose_plot_prompt` |
| scenes | `{place, plot_element, beat}[]` | the plot outline, validated JSON | `state.scenes` |
| plot_continuation_prompt | `string` | plot prompt + edited scenes + continue cue | `compose_plot_continuation_prompt` |
| location_names | `string[]` | unique `place` values extracted from scenes | `extract_location_names` |
| location_prompts | `string[]` | prefix + log line + title + one place name | `compose_location_prompts` |
| locations | `{name, description}[]` | one description per place | `state.locations` |
| scene_characters | `{scene_index, characters:string[]}[]` | characters whose names appear in a scene's beat | `match_scene_characters` |
| dialogue_prompts | `string[]` | prefix + log line + title + place description + scene characters + beat, one per scene | `compose_dialogue_prompts` |
| dialogues | `string[]` | screenplay dialogue text, one per scene | `state.dialogues` |
| dialogue_selection / scene_selection / location_selection | index | the scene or location the writer chose | UI selection state |
| dialogue_continuation_prompt | `string` | the scene's dialogue prompt + existing dialogue + continue cue | `compose_dialogue_continuation_prompt` |
| script | `string` | title + scenes with locations and dialogue, assembled into text | `compose_script`; writer edits produce script_2 |

## Transformations

| process | step | implementation |
|---|---|---|
| 1 | human select prompt set | prompt set `<select>` in the Log line panel |
| 1 | tool compose → title_prompt | `hierarchy.compose_title_prompt` (`POST /api/title`) |
| 1 | model generate → title | `generation.generate_title` |
| 1 | tool compose → character_prompt | `compose_character_prompt` (`POST /api/characters`) |
| 1 | model generate → characters | `generate_characters` (validated JSON) |
| 1 | tool compose → plot_prompt | `compose_plot_prompt` (`POST /api/plot`) |
| 1 | model generate → scenes | `generate_scenes` |
| 1 | tool extract → location_names | `extract_location_names` (`POST /api/locations`) |
| 1 | tool compose → location_prompts | `compose_location_prompts` |
| 1 | model generate → locations | `generate_location` (parallel) |
| 1 | tool match → scene_characters | `match_scene_characters` (`POST /api/dialogues`) |
| 1 | tool compose → dialogue_prompts | `compose_dialogue_prompts` |
| 1 | model generate → dialogues | `generate_dialogue` (parallel) |
| 1 | tool compose → script | `compose_script` (`POST /api/script`) |
| 2 | model generate → title_candidates | `POST /api/title/alternatives` (N calls with the same prompt) |
| 2 | human select / tool extract → title_2 | candidate list + "Use this title" |
| 3 | human specify regenerate / model generate | "Regenerate characters" button, `POST /api/characters/regenerate`; earlier suggestions are kept and can be browsed until one is kept |
| 4 | human modify characters | editable character cards (add, delete, edit) |
| 4 | tool compose plot_prompt_2 / model generate scenes_2 | "Generate plot from these characters" (`POST /api/plot`) |
| 5 | human modify scenes | editable scene cards (add, delete, edit) |
| 5 | tool compose / model expand → scenes_4 | "Continue plot" (`POST /api/plot/continue`) |
| 6 | human select location / modify | location list + description editor |
| 7 | human select scene / modify dialogue | scene list + dialogue editor |
| 8 | human select / tool extract / compose / model expand / tool modify | "Continue dialogue" on the selected scene (`POST /api/dialogue/continue`); the result replaces that scene's entry |
| 9 | human modify log line | the log line is always editable; earlier versions are kept; "Regenerate everything from log line" reruns process 1 |
| 10 | human modify script | the Script panel has an editable textarea, "Re-assemble from parts", and "Download .txt" |

## Open choices (defaults taken)

- Layout: a left rail with the hierarchy levels (Log line → Title → Characters → Plot → Locations → Dialogue → Script) and a main panel for the selected level. Each level shows its composed prompt in a collapsible "Prompt" box.
- Process 1 runs in two ways: "Generate full script" chains all levels, and per-level "Generate" buttons run one level at a time so processes 2–8 can happen in between.
- Model: the CLI default, which the `CLAUDE_MODEL` env var can override.
- Number of alternative titles: 3.
