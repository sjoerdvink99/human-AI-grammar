# PLAN — System X (hierarchical script writer)

The design has no goal, description, representation descriptions, references or images.
From the identifiers (log line, title, characters, plot/scenes, locations, dialogues, script)
the system is a co-writing tool that turns a one-sentence log line into a screenplay/stage script
in stages, each stage a model call conditioned on earlier stages, with per-stage human editing,
regeneration and continuation.

Plan was written and the recommended defaults taken without waiting for confirmation (per experiment instructions).

## Stack (repository was empty)

- **Backend:** Node 20, built-in `http` only (no npm dependencies). `server.js` serves static files and the API.
- **Model provider:** one function `callModel()` in `src/model.js`, which runs `claude -p --output-format json`
  with `CLAUDECODE` removed from the environment, tools disabled, prompt on stdin. Swap provider by editing that one function.
- **Frontend:** vanilla ES modules in `public/` (no build step). Tool steps (compose / extract / match / modify) live in
  `public/shared/tools.js`, imported by both the browser and the Node tests.
- **Persistence:** project state in browser `localStorage` (single project, export/import JSON).
- **Tests:** `node --test` on the deterministic tool steps and model-output validation.

## Representations

| Identifier | Type | Contents | File |
| --- | --- | --- | --- |
| log_line | `string` | one-sentence premise; editable in sidebar (P1) and on Script tab (P9) | public/app.js (`state.log_line`) |
| prompt_sets | `PromptSet[]` `{id,name,description,prefixes}` | built-in style packs | public/shared/promptSets.js |
| prompt_prefixes | `{title,characters,plot,location,dialogue}` strings | prefixes of the chosen set | `state.prompt_prefixes` |
| title_prompt | `string` | composed prompt | `state.title_prompt` |
| title | `string` | play title | `state.title` |
| title_candidates | `string[]` | alternative titles (P2) | `state.title_candidates` |
| title_selection | `number` index into candidates | | `state.title_selection` |
| character_prompt | `string` | composed prompt | `state.character_prompt` |
| characters | `{name,description}[]` | cast; history of rounds kept (P3 loop) | `state.characters`, `state.character_rounds` |
| character_regeneration_request | `'regenerate_all' \| 'add_one'` | buttons | Characters tab |
| plot_prompt | `string` | composed prompt | `state.plot_prompt` |
| scenes | `{id,place,plot_element,beat}[]` | ordered plot outline | `state.scenes` |
| plot_continuation_prompt | `string` | composed prompt (P5) | transient |
| location_names | `string[]` | unique places from scenes | transient |
| location_prompts | `string[]` | one per location | `state.location_prompts` |
| locations | `{name,description}[]` | | `state.locations` |
| scene_characters | `{scene_id, characters: string[]}[]` | characters matched per scene | `state.scene_characters` |
| dialogue_prompts | `{scene_id → string}` | one per scene | `state.dialogue_prompts` |
| dialogues | `{scene_id → string}` | scene dialogue text | `state.dialogues` |
| dialogue_selection / scene_selection / location_selection | scene id / location index | UI selection | `ui.*` |
| dialogue_continuation_prompt | `string` | composed (P8) | transient |
| script | `string` | full composed script; `script_edited` flag marks script_2 | `state.script` |

## Transformations

| Process | Step | Code |
| --- | --- | --- |
| P1 | human select prompt set | `renderPromptSets()` cards, public/app.js |
| P1 | tool compose title_prompt | `composeTitlePrompt` tools.js |
| P1 | model generate title | op `generate_title` src/ops.js |
| P1 | tool compose character_prompt | `composeCharacterPrompt` |
| P1 | model generate characters | op `generate_characters` |
| P1 | tool compose plot_prompt | `composePlotPrompt` |
| P1 | model generate scenes | op `generate_scenes` |
| P1 | tool extract location_names | `extractLocationNames` |
| P1 | tool compose location_prompts | `composeLocationPrompt` |
| P1 | model generate locations | op `generate_location` (parallel) |
| P1 | tool match scene_characters | `matchSceneCharacters` |
| P1 | tool compose dialogue_prompts | `composeDialoguePrompt` |
| P1 | model generate dialogues | op `generate_dialogue` (parallel) |
| P1 | tool compose script | `composeScript` |
| P2 | model generate title_candidates | op `generate_title_candidates` (from title_prompt) |
| P2 | human select / tool extract title | candidate list click → `extractTitle` |
| P3 | human specify regeneration request → model generate characters (loop) | Characters tab buttons → `generate_characters` with request |
| P4 | human modify characters → compose plot_prompt_2 → model generate scenes_2 | editable cards → "Regenerate plot from these characters" |
| P5 | human modify scenes → compose continuation → model expand scenes_4 | editable scene list → "Continue plot" (op `expand_scenes`) |
| P6 | human select location → human modify | location list + editor |
| P7 | human select scene → human modify dialogue | scene list + dialogue textarea |
| P8 | human select dialogue → extract → compose continuation → model expand → tool modify | "Continue this dialogue" (op `expand_dialogue`, `replaceDialogue`) |
| P9 | human modify log line on script view | Script tab log-line field |
| P10 | human modify script | Script tab textarea |

## Open choices and defaults taken

- Model: `claude` CLI, model `sonnet` by default (env `CLAUDE_MODEL`), for latency.
- Layout: left sidebar (log line, prompt sets, pipeline progress); right tabbed workspace, one tab per stage.
- Structured outputs: JSON requested in prompt, extracted and validated in code, one retry on invalid output.
- After scenes change (P4/P5), dialogues are kept for surviving scene ids; a "Generate missing locations & dialogue" button re-runs the P1 stages for new scenes only (no new step type).
- Script recomposes automatically from stages unless the user has hand-edited it (script_2); then a "Recompose" button asks before overwriting.
