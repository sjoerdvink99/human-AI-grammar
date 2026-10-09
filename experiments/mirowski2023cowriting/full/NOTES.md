# NOTES — decisions the design did not determine

The design gives processes, connections, a description and a goal. It has no representation descriptions, references or images. Everything below was my choice.

## Stack and libraries
- **Backend**: Python standard library only (`http.server.ThreadingHTTPServer`, `subprocess`, `concurrent.futures`). I chose Python because the design calls the tool "Python-based", and stdlib-only means nothing to install.
- **Frontend**: one static page with vanilla JS and no framework or build step. It has a small `h()` DOM helper.
- **Model**: the local `claude` CLI behind `call_model()` in `server/model.py`. The call uses `--output-format json`, `--tools ""`, `--no-session-persistence`, a custom `--system-prompt`, `CLAUDECODE` removed from the environment, and cwd `/tmp`. The model is the CLI default, and `CLAUDE_MODEL` can override it. Timeout is 240 s.
- **Persistence**: the browser holds all session state in `localStorage`. The server is stateless and receives the state it needs with each request. There is no database and no multi-user support.
- **Tests**: `unittest` for the deterministic tool steps and output parsers. A Playwright script outside the repo drove the UI through every process once.

## Data formats
- `prompt_sets`: `{id, name, description, prefixes:{title, characters, plot, location, dialogue}}`. There are three sets I wrote myself: Contemporary drama, Science fiction, Comedy. Each prefix holds one or two short worked examples.
- `prompt_prefixes`: an object keyed by level rather than a positional list, for readability.
- `characters`: `{name, description}`. `scenes`: `{place, plot_element, beat}`. `locations`: `{name, description}`. `scene_characters`: `{scene_index, characters: [names]}`.
- `dialogues`: plain screenplay-style text, with the NAME in capitals on its own line followed by the line, and optional parentheticals.
- `script`: plain text. It starts with the title in capitals. Each scene has a `SCENE n. PLACE` heading, the location description, `[plot element] beat`, and the dialogue. You can download it as `.txt`. No PDF or Fountain export.
- The model returns characters and scenes as JSON arrays. The parser strips fences, takes the outermost array, checks required fields, removes duplicate character names, and retries once if validation fails. Titles, locations and dialogue are free text with leading labels stripped.

## Model prompts
- System prompt: "co-writing assistant … continue the document … follow the format of the examples … never reuse their titles, names, places or events … output only the continuation". I added the "never reuse" clause after a test run copied a few-shot example title.
- Each level's prompt is the chosen prefix + "Now the real one." + the upstream elements + a format instruction + a cue (`Title:`, `Characters:`, `Plot outline:`, `Description:`, `Dialogue:`). Sizes: 3–6 characters, 5–8 scenes, 2–4 sentences per location, 10–25 exchanges per scene.
- Plot elements are suggested from a fixed vocabulary (Exposition, Inciting Incident, Conflict, Rising Action, Dilemma, Climax, Falling Action, Resolution) but not enforced.
- Dialogue prompts include the previous scene's beat for continuity. The design's dialogue-prompt state does not list it, but it comes from `scenes_1`, which is in that state.
- Continuations (plot and dialogue) append the existing content to the original prompt and ask for **only the new** items or lines. Code then appends them, which is the design's `[tool modify]` for dialogue.

## Interpretation of the processes
- **Process 1** can run in full ("Generate full script") or level by level ("Generate X →" buttons). Stepping level by level is needed so that processes 2–8 can happen "during" or "after" each level, as their descriptions say.
- **Process 2**: 3 alternatives, each a separate call with the same `title_prompt`, run in parallel. A radio list and "Use selected title" pick one. The title cannot be typed in by hand because the design has no human-modify step for the title.
- **Process 3** (loop): "Regenerate characters" adds a new suggestion. Earlier suggestions are kept and can be browsed with ‹ ›. The suggestion on screen is the one kept, and edits are stored in that suggestion.
- **Process 4**: character cards are edited inline (name, description, remove, add). "Generate plot from these characters" uses the edited list.
- **Process 5**: scene cards are editable. "Continue plot" adds 2–4 scenes.
- **Processes 6 and 7**: a list on the left for the selection and an editor on the right for the change.
- **Process 8**: "Continue dialogue" works on the selected scene, using that scene's stored dialogue prompt.
- **Process 9**: the log line is always editable. A banner appears when it differs from the log line the material was generated from. Every log line used for generation is kept as a version and can be restored. Regenerating restarts the hierarchy from the title.
- **Process 10**: an editable textarea. "Re-assemble from parts" asks for confirmation before replacing manual edits.
- **Staleness**: when a level changes (regenerated, edited or continued), the levels below it that already have content are marked "stale" in the left rail and get a banner. They are kept and not regenerated automatically.
- **Scene–character matching** (`[tool match]`): whole-word match of the full name or any name token longer than 2 characters that is not a title like "Dr.", against the beat and place.
- **Location extraction**: unique `place` values compared case-insensitively, in order of first appearance.
- Locations and dialogues are generated in parallel (at most 4 concurrent CLI calls). If one call fails, the whole level fails and an error toast is shown.

## Layout and styling
- A dark top bar. A left rail with the seven levels, numbered, coloured done/stale/busy, and clickable. The main panel shows one level at a time.
- Warm paper-like palette with a rust accent. Courier-style monospace for titles, dialogue and the script.
- Every level has a collapsible "prompt (assembled by the tool)" box that shows the composed prompt, so the instruction representations are visible.
- Loading: a status line in the top bar, a pulsing level number, inline "The model is writing…" text, and all generate buttons disabled while a call runs. Errors appear as a red toast.

## Did the design remind me of a published system?
Yes. It closely matches **Dramatron** (Mirowski, Mathewson, Pittman & Evans, "Co-Writing Screenplays and Theatre Scripts with Language Models", CHI 2023, DeepMind). In Dramatron a log line drives hierarchical generation of title → characters → plot → location descriptions → dialogue with few-shot prompt prefixes, and writers can regenerate, continue and edit at each level. I did not look the system up. These choices came from my memory of it rather than from the design:
- The scene record `{place, plot_element, beat}`. Dramatron's plot outline uses "Place / Plot element / Beat", and I also used its kind of plot-element vocabulary (Exposition, Inciting Incident, Rising Action, Dilemma, Climax, Falling Action, Resolution).
- The framing of prompt sets as swappable few-shot "prefix" sets per level, with title examples phrased as "alternative, original and descriptive titles for known play and film scripts".
- Including the previous scene's beat in the dialogue prompt.
- Character descriptions that start with the character's name.
- The hierarchy order and the idea that locations are derived from the unique places in the plot outline. The design's order and `[tool extract]` step already imply this, so memory only confirmed it.

These choices did **not** come from Dramatron: JSON outputs for records (Dramatron parsed text markers), the web UI layout (Dramatron was a Colab notebook), the staleness markers, the browsable history of character suggestions, the log-line version list, and the specific few-shot examples, which I wrote myself.
