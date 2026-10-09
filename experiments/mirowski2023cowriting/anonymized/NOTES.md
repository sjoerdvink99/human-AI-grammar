# NOTES — decisions the design did not determine

The design (`design.json`) contains only the ten expressions: no goal, no description,
no process names or descriptions, no representation descriptions, no references, no
images, and opaque identifiers (`r1`…`r26`). Nearly everything about *what* the system
is about was therefore my decision.

## Domain / meaning of the representations
- **Domain**: interpreted as a screenplay/script co-writing pipeline. The meanings of all
  26 identifiers (logline, style preset, title, characters, scenes, places, locations,
  scene→location matches, dialogue, script, …) are my inference; the full table is in
  `PLAN.md`.
- **r2 / r3**: r2 = four built-in style presets (Contemporary drama, Science fiction,
  Comedy, Myth & fable), each a record of per-stage guidance; r3 = the five guidance texts
  (title, characters, plot, location, dialogue) of the selected preset. Preset content
  written by me. Single selection (one preset at a time).
- **Record schemas**: character `{name, description}`; scene `{place, plotElement, beat}`;
  location `{place, description}`; match `{sceneIndex, locationIndex}` (−1 when unmatched).
- **r19** (instruction categorical) = `add` (append one new character) | `regenerate`
  (replace the whole cast). The loop stops whenever the user stops clicking.
- **r18 / r21 / r22 / r23** (selection categorical) = list indices.
- **r10 extraction**: unique place names, normalised by lowercasing, collapsing spaces and
  dropping a leading article. **r13 matching**: exact normalised name, then substring.
- **r16 format**: uppercase title, then per scene `SCENE n. PLACE`, the location
  description in parentheses, `[plot element: beat]`, then the dialogue. Plain text.
- Process 2 replaces the title (r5_2) but does not auto-regenerate downstream stages;
  likewise process 9 (logline edit) does not trigger anything — the user re-runs.
- The final compose (r16) recomputes the scene→location match internally, because r13 is
  no longer in the state preceding that step in the design.
- The plot prompt (r8) does not include the title, so that process 1 and process 4
  (whose compose state lacks r5) build the same prompt.
- The dialogue prompts (r14) include the characters (r7), since r7 is in the state
  preceding that compose step, plus the previous scene's beat for continuity.

## Model prompts
- One shared system prompt ("co-writing assistant… follow the requested output format").
- One prompt per model operation, each tagged `TASK: …` (TITLE, TITLE_CANDIDATES,
  CHARACTERS, CHARACTERS_ADD, PLOT, PLOT_CONTINUE, LOCATION, DIALOGUE, DIALOGUE_CONTINUE)
  and built only from the named representations; see `src/pipeline.js`.
- Counts chosen: 5 title candidates, 3–6 characters, 5–9 scenes, 1–3 continuation scenes,
  6–12 continuation dialogue lines.
- Structured outputs are requested as JSON, parsed tolerantly (code fences / surrounding
  prose), validated (non-empty, required string fields), and retried once with the error
  message. Duplicate-name characters from "add" are rejected.
- Location and dialogue generation run in parallel, at most 3 calls at a time.

## Model provider
- `claude -p --output-format json`, prompt on stdin, `--system-prompt`, `CLAUDECODE`
  removed from the environment, run in the OS temp dir so no project context is picked
  up; `result` field taken from the JSON. Optional `CLAUDE_MODEL`, 180 s timeout.
  All behind `callModel()` in `src/model.js`. A deterministic mock (`MOCK_MODEL=1`) is
  included for tests and offline demos.

## Stack and libraries
- Zero-dependency Node 20 (`node:http`) server; vanilla ES-module JS, HTML and CSS front
  end; `node:test` for tests. No build step. One POST endpoint per transformation.
- Pipeline orchestration in the browser, so each stage shows up as it completes.

## Layout, styling, interaction
- Two columns: a sticky left sidebar (logline, preset cards, "Generate full script",
  step-by-step progress list showing every transformation of process 1) and a right
  column of stage panels in pipeline order: Title, Characters, Scenes, Locations,
  Dialogue, Script.
- Characters as editable cards; scenes as an editable table; locations and dialogue as a
  pick list beside an editor; script as a large monospace textarea with .txt download.
- Composed prompts (r4, r6, r8, r14) are shown in collapsible "Prompt" sections.
- Loading: a "Generating…" overlay on the stage being produced, a status line in the
  header, and all action buttons disabled while a step runs. Errors appear in the header.
- Extra conveniences not in the design: "+ Blank character", "+ Blank scene", remove
  buttons (all forms of `[human modify]`), "Generate locations & dialogue from these
  scenes" (re-entering process 1 at `[tool extract]`), "Re-assemble script" (process 1's
  final compose), Undo per artifact, "New project", localStorage autosave.
- Neutral, warm-grey palette with one blue accent; Georgia for the title.

## Verification
- `npm test`: 7 tests pass (tool steps + mock end-to-end).
- Full process 1, 2, 3, 5 and 8 run against the real `claude` CLI through the HTTP API
  (~2 min 40 s), producing a coherent script.
- Headless-Chromium walkthrough (mock model) exercised all ten processes in the UI with
  no console errors. It caught one bug, which I fixed: leaving a text field re-rendered
  the preset buttons and swallowed the click.
- Known gap: no "stale" indicator when an upstream stage changes after downstream stages
  were generated; the location list summary updates only on the next full render.

## Did the design remind me of a published system?
Yes — strongly of **Dramatron** (Mirowski et al., "Co-Writing Screenplays and Theatre
Scripts with Language Models", CHI 2023). The shape matches its hierarchical generation:
logline → title → characters → plot (scenes with place / plot element / beat) → location
descriptions → per-scene dialogue → assembled script, with prompt "prefix sets" chosen up
front, title sampling, adding characters one at a time, continuing the plot, and
continuing dialogue.

Choices that came from that knowledge rather than from the design:
- Interpreting the whole system as script writing, and the specific meanings of r1
  (logline), r5 (title), r7 (characters), r9 (scenes), r10/r12 (places/location
  descriptions), r15 (dialogue), r16 (script).
- The scene record fields `place`, `plotElement`, `beat`, and the dialogue prompt using
  the previous beat.
- r2/r3 as style "prefix sets" with per-stage guidance (I wrote my own content; I did
  not reproduce Dramatron's prefixes, and I used instructions rather than few-shot
  example scripts because the backend is a chat model).
- r19 as add-one-character vs regenerate, and process 8 as "continue this scene's
  dialogue".
- Nothing was looked up; the design gave no references, and no original code or text
  was consulted.
