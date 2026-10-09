# NOTES — decisions the design did not determine

`design.json` contains only the nine process expressions. It has no goal, process descriptions, representation descriptions, references or images. Everything below was my choice.

## Interpretation

- **What the system is.** From identifiers such as `design_task`, `idea_map`, `analogy_prompt`, `target_distance`, `computed_distance` and `final_solution`, I read it as a design-ideation tool. Humans and an AI grow a shared map of ideas, and ideas can be derived from one another at a controllable or measured conceptual distance.
- **Root of the map.** The `idea_map` root node holds the `design_task`. Processes 3–5 do not carry `design_task` in their state, so the analogy prompt (process 4) reads the task from the root node. That keeps "prompt built only from the preceding state" true.
- **Graph structure.** Initial and standalone ideas attach to the root with dashed links. Derived ideas attach to their source with a solid link labelled with the distance. This makes the map a tree, so a tree layout always works.
- **Process triggers.** Every process is user-triggered by a button. Processes 2–5 can repeat without limit (they loop back to `idea_map`). Process 1 re-runs from the same or an edited task through "Generate idea map", after a confirmation because it replaces the map.
- **`new_creation_request` values**: `novel`, `practical`, `wildcard`.
- **`human_creation_mode` values**: `write` (title and description) or `sketch` (title, freehand canvas and an optional caption).
- **`human_reasoning_mode` values**: `refine`, `adapt`, `reframe`. Each is shown with a one-line explanation. The mode is stored on the idea and shown on the focus-view arrow. It is not sent to model_2, because the design's state at that step contains the source and the derived idea but not the mode.
- **`target_distance`**: a slider from 0 to 1 (step 0.05) with three bands: near < 0.34 ≤ medium < 0.67 ≤ far. Each band has its own instruction in the prompt, and the numeric value is included as well.
- **`idea_vectors` / model_2.** No embedding API was available, and the experiment requires the Claude CLI for every model step. So model_2 "translates" ideas into vectors by rating each idea on 12 fixed semantic dimensions (physical↔digital, individual↔social, …), with its own system prompt and schema. This is a substitute for real text embeddings. Swap it in `embedIdeas` if an embedding provider becomes available.
- **`computed_distance` (tool_2).** It is the cosine distance between the vectors after centring them at 0.5, mapped to [0,1]: 0 = same, 0.5 = unrelated, 1 = opposite. If a vector is all-neutral, a normalised Euclidean distance is used instead.
- **AI-derived ideas** store their *target* distance. Human-derived ideas store their *measured* distance, and the UI says which kind each one is. AI-derived ideas are not measured, because the design has no translate/evaluate step in process 4.
- **The computed distance is shown, not reviewed.** The design goes straight from `computed_distance` to `[tool_1 modify]`, so the idea is added at once and a toast reports the measured distance.
- **Focused path**: the chain from the root to the focused idea, plus the focused idea's direct children.
- **Final solution**: `{sourceId, version, title, description, sketch, history[]}`. Every save in process 9 creates a new version, and earlier versions can be loaded back into the editor. Choosing a new final idea asks for confirmation and replaces the history. The design task (root) cannot be chosen.
- **No extra steps.** I did not add deleting, editing or regenerating ideas on the map, because the design has no such steps. AI outputs are committed directly, as the design specifies (`generate~` is followed by `tool modify`, not a human step).

## Generative-output handling (`~`)

- Responses use structured output (`--json-schema`), which is read from `structured_output`. If that is missing, the app falls back to extracting JSON from the text.
- `validateIdeas` checks the ideas in code: non-empty title and description, length limits, the exact count, and no duplicate titles against the map or within the batch. An invalid output is retried once, and then an error is shown.
- model_2 vectors are checked for count, length and numeric values, and clamped to [0,1].
- In the UI, a pending chip with a spinner appears for each in-flight step, and errors appear as a toast with a **Retry** button. Several model calls can run at once. The server merges each result into the current map (`mergeMap`) and throws a result away if the map was regenerated in the meantime (`mapId`).

## Model prompts

- model_1 system prompt: "creative design ideation partner", with titles of at most 8 words and descriptions of 2–3 sentences.
- Initialization: 5 diverse ideas, varying the mechanism, the user group and the technology.
- New creation: the task, the full list of existing ideas, and the request kind, with an instruction not to duplicate.
- Analogy: the task, existing ideas, the source idea, the numeric distance and a band instruction:
  - NEAR = variation
  - MEDIUM = analogical transfer of the principle
  - FAR = distant analogy from a remote domain
- model_2: a rater prompt with the 12 dimensions, returning one vector per idea.
- CLI flags: `--tools ""` (no tool use), `--no-session-persistence` and `--system-prompt`. Set `CLAUDE_MODEL` to choose a model.

## Stack, layout, styling

- Node 20, Express 4 and plain ES-module JavaScript, with no build step. D3 v7 handles the layouts and zoom. Tests use `node:test`. The idea-map logic and the distance function live in `shared/` and are used by both the server and the browser.
- Persistence: a single-user JSON file, `data/session.json`.
- Layout:
  - top bar: task text area, "Generate idea map" and "Reset"
  - main pane: toolbar (overview-mode toggle, "New AI idea" request buttons, "+ My idea"), then the zoomable map, then a legend
  - right sidebar: the "Selected idea" panel with the derive, focus and choose actions, and the "Final solution" editor below it, so the map stays visible while editing (process 9's state includes `idea_map`)
- The focus view replaces the map area. It shows a horizontal chain of cards with arrows labelled by mode and distance, and the derived children below.
- Overview modes:
  - **Tree**: horizontal d3.tree.
  - **Network**: force layout where link length grows with the derived distance, which makes distance visible spatially.
  - **Timeline**: x = creation order, with lanes for Task, AI and Human, and arcs for links.
- Colours: indigo for AI, amber for human, slate for the task, teal accent for the final solution's ring and the primary buttons. System font.

## Verification

- `npm test` passes 5 tests, with the model stubbed.
- An end-to-end run against the real Claude CLI succeeded for processes 1, 2, 4 and 5 (four calls in parallel, merged correctly). Example measured distances were 0.03 for a refinement and 0.43 for a reframe.
- Processes 3 (including sketch), 6, 7, 8 and 9 were driven in headless Chromium with no console errors.
- Not covered: there are no automated browser tests in the repo. The Playwright scripts were run ad hoc outside it.

## Did the design remind me of a published system?

Yes. The combination of an AI-seeded idea map, AI-generated ideas derived from a selected idea at a user-chosen *conceptual distance* (near or far analogies), human-derived ideas whose distance is *measured with embeddings*, and overview and focus views of the ideation history strongly resembles the CHI and UIST line of work on **analogy-driven, distance-controlled AI design ideation**. The closest match I know is a node-based ideation tool in the style of the "creative distance" or "ideation map" research prototypes, building on work such as *Kittur et al.'s analogy-mining systems* and the near/far analogy literature (Gentner; Fu et al. on conceptual distance in design-by-analogy). I cannot name one specific paper with confidence, and I did not look anything up.

Choices that came from that background knowledge rather than from the design:
- The three bands near / medium / far and their prompt wording: variation, analogical transfer of a principle, distant analogy from a remote domain. This follows the design-by-analogy literature.
- Encoding the distance as **link length** in the network view, and labelling links with distance values.
- Treating `computed_distance` as an embedding-style cosine distance between source and derived idea, which is the usual approach in that literature. The 12-dimension rating vector is my workaround, not something from a paper.
- Interpreting `focused_path` as the lineage from the task to the idea ("how did we get here"), which is common in ideation-history views.

Everything else is my own default: the request kinds, the creation and reasoning modes, the timeline view, the sketch mode, versioned final-solution editing, the layout and the styling.
