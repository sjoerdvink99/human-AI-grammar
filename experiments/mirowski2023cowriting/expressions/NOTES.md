# NOTES — decisions the design did not determine

The design gives ten process expressions and nothing else: no goal, no system or process descriptions,
no representation descriptions, no references, no images. Everything below was my choice.

## Interpretation

- **What the system is.** From the identifiers (log_line, title, characters, scenes with places,
  locations, dialogues, script) I read it as a tool that writes a screenplay or stage script in stages
  from a one-sentence premise. Each stage feeds the next.
- **How the processes fit together.** P1 is the automatic "Write script" run. P2–P10 are edits on its
  results, each in the tab for its stage: Title (P2), Characters (P3, P4), Plot (P5), Locations (P6),
  Dialogue (P7, P8) and Script (P9, P10).
- **P1 is fully automatic** after the human picks a prompt set. Its stages run in order and fill the
  tabs as they finish. A progress list in the sidebar shows every step of P1.
- **prompt_sets / prompt_prefixes.** These are four built-in "style packs": Stage drama, Science
  fiction, Comedy, Mystery/noir. Each has one prefix per stage (title, characters, plot, location,
  dialogue), and each prefix sets genre, tone and format. Picking a card is the `[human select]`. The
  prefixes are short instructions with example titles, not long few-shot exemplars.
- **title_selection / scene_selection / location_selection / dialogue_selection** (categorical) are
  plain UI selection state. They are an index or a scene id, picked by clicking a list item.
- **P2.** "Suggest alternative titles" asks the model for 5 titles from the existing title_prompt. You
  click one to use it. Only the latest batch of candidates is kept. The title itself has no text field
  because the design has no human modify step for it.
- **P3 regeneration request** offers two categorical values as buttons: `regenerate_all` (a new cast,
  told which names to avoid) and `add_one` (one new character added to the cast). The loop keeps every
  round, and ◀ ▶ lets you browse and restore earlier rounds.
- **P4.** Character cards edit in place: name, description, add, remove. "Regenerate plot from these
  characters" rebuilds the plot prompt from log line + prefixes + characters. It leaves out the title,
  because the design's P4 state has none. The new plot replaces the scenes and drops the old dialogue,
  after a confirm dialog.
- **P5.** Scenes edit in place: place, plot element, beat, move up/down, add, delete. "Continue plot"
  sends the current plot_prompt plus the edited outline and asks for 2–4 more scenes, which are
  appended. The current plot_prompt may come from P1 or from P4.
- **Scenes added by P4 or P5** have no locations or dialogue. A "Generate missing locations (n) &
  dialogue (m)" button runs the same P1 stages (extract → compose → generate locations → match →
  compose → generate dialogue) for just those scenes. No new kind of step is added; it reuses P1's.
- **P6.** You can edit only the location description. Names are the join key between scenes and
  locations, so renaming would break the link.
- **P7/P8** share one scene list, which acts as both scene_selection and dialogue_selection. The
  dialogue text area is the P7 edit. "Continue this dialogue" is P8: extract that scene's prompt and
  text, compose a continuation prompt, the model writes only the new lines, they are appended
  (dialogue_2), and the result replaces that scene's entry (dialogues_3).
- **P9.** The log line is editable on the Script tab, sharing state with the sidebar field. It does not
  regenerate anything by itself. Later regenerations use it (plot from characters, and "Write script",
  which re-runs P1). The P3 character prompt was composed earlier, so it keeps the old log line.
- **P10.** The script is a plain text area. The script follows the stages and is recomposed after any
  stage edit, until you edit it by hand (script_2). After that it shows an "edited by hand" badge and
  stops updating, and a "Recompose from stages" button with a confirm dialog overwrites your edits.
- **scene_characters match.** A character matches a scene when their full name, or any part of the
  name with 3+ letters, appears as a whole word in the beat or plot element (case-insensitive). Titles
  such as "Dr" or "Captain" are ignored. If no character is named, the scene falls back to the whole
  cast. Matched names show as chips on each scene.
- **Dialogue prompt contents:** prefix, title, log line, scene number, place, location description,
  plot element, beat, previous scene's beat, and the matched characters with their descriptions.
- **Location prompt contents:** prefix, title, log line, location name, and the beats of the scenes
  set there.
- **Versions.** Earlier versions are kept only where the design loops or compares: character rounds
  (P3). Everything else is edited in place. Export/import JSON covers saving snapshots.

## Data formats

- characters: `{name, description}[]`
- scenes: `{id, place, plot_element, beat}[]`. The ids are client-generated and key dialogues and
  scene_characters.
- locations: `{name, description}[]`
- dialogues / dialogue_prompts: objects keyed by scene id
- scene_characters: `{scene_id, characters: string[], fallback}[]`
- script: plain text. The title is in capitals, then for each scene: `SCENE n. PLACE`, the location
  description, `[plot element] beat`, and the dialogue.
- Dialogue text uses `NAME: line`, with stage directions in parentheses.

## Model prompts and validation

- There is one system prompt per model operation in `src/ops.js`: generate_title,
  generate_title_candidates, generate_characters, generate_scenes, expand_scenes, generate_location,
  generate_dialogue, expand_dialogue. The user prompt is always the prompt built by a tool compose step.
- Structured outputs ask for JSON only. The server strips code fences, pulls the JSON out of the
  reply, checks the required fields, and removes duplicate character names. On invalid output it
  retries once, telling the model what was wrong. Plot asks for 6–10 scenes, continuation for 2–4,
  dialogue for 12–30 lines, and dialogue continuation for 8–16 lines.

## Stack, libraries, provider

- Node 20 built-in `http` server, no npm dependencies. Vanilla ES-module frontend with no build step.
  The tool steps live in `public/shared/tools.js`, shared by the browser and the tests.
- Provider: the `claude` CLI (`-p --output-format json --tools "" --system-prompt … --model sonnet`),
  run from the temp directory with `CLAUDECODE` unset. It all sits behind `callModel()` in
  `src/model.js`. I chose Sonnet for speed, and `CLAUDE_MODEL` overrides it. At most 4 model processes
  run at once, and each call times out after 240 s.
- Only one model operation runs at a time in the UI. All model buttons are disabled while one runs,
  with a spinner on the active button. Errors appear inline and as a toast. Text editing stays
  available.
- Persistence: one project in browser `localStorage`, plus export/import JSON and reset.
- Tests: `node --test` for the tool steps, validators and retry. `scripts/walkthrough.mjs` is an
  optional Playwright walk through every process against the real model.

## Layout and styling

- A left sidebar holds the log line, prompt-set cards, the "Write script" button, P1 progress and
  export/import/reset. The main area has the tabs Title, Characters, Plot, Locations, Dialogue and
  Script, with counts on the tabs.
- Warm paper-like palette with a rust accent. Titles use a serif font; dialogue and the script use a
  Courier-style monospace font, as screenplays do. Characters are shown as a card grid, scenes as a
  numbered editable list, and locations and dialogue as a list/detail split.
- Each stage can show the prompt that produced it in a collapsible "… prompt" panel.

## Did the design remind me of a published system?

Yes. It matches **Dramatron** (Mirowski, Mathewson, Pittman & Evans, "Co-Writing Screenplays and
Theatre Scripts with Language Models", CHI 2023, DeepMind). Dramatron generates hierarchically from a
log line to title, characters, plot (scenes with place, plot element and beat), location descriptions
and dialogue, using prompt prefix sets and letting the user edit, regenerate or continue each level.
The identifiers (`log_line`, `prompt_prefixes`, `plot_continuation`, `dialogue_continuation`) point
strongly to it.

Choices that came from that knowledge rather than from the design:
- The **scene fields `place`, `plot_element`, `beat`**. The design only says `scenes: artifact record`.
- **plot_element values** taken from a dramatic arc (Exposition, Inciting incident, Rising action,
  Crisis, Climax, Resolution).
- Using the **previous scene's beat** in the dialogue prompt, and having location prompts and
  dialogue prompts draw on place names extracted from scenes.
- Reading **prompt_sets** as genre/style prefix packs, one prefix per generation level. Dramatron
  ships prefix sets drawn from existing plays. Mine are short genre instructions I wrote myself, not
  copies.
- Calling the overall flow "Write script" from a log line, and treating continuation as *append new
  material* for both plot and dialogue.

I did not consult the paper or code. The UI (tabs, cards, sidebar), the matching heuristic, the JSON
formats, prompts, versioning and provider are my own choices. Dramatron's original was a Colab
notebook with text widgets, not this layout.
