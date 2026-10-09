# NOTES: decisions the design did not determine

`design.json` contains only three grammar expressions. Its goal, its descriptions (system-level and per process), its representation descriptions, its references and its images are all empty. Everything below was my choice.

## Interpretation
- **Domain.** From the identifiers (`story_script`, `initial_layout`, `edit_gesture`, `layout_constraint`, `sketched_path`, `final_storyline`) I read the system as a **storyline visualization** authoring tool. Characters are lines over time, and characters who share a scene are grouped. Nothing in the design names storylines explicitly.
- **story_script (record).** `{title, timeframes, characters[{id,name,color}], sessions[{id,start,end,members,location}]}`. It is validated on load, and a character may not be in two sessions at once. It is edited as raw JSON in a textarea, with a sample story and JSON upload. The sample ("The Lighthouse at Gull Point") is original.
- **Layouts (artifact visual).** Stored as `{orders per timeframe, y per character per timeframe, constraints, sketches, metrics}` and rendered as SVG. Sessions are soft grey boxes, location labels appear at the start of each session, and names are written at the start of each line.
- **Layout algorithm (tool execute).** For ordering, barycentric sweeps (4 forward/backward passes) with order constraints re-applied after each sort. For vertical positions, a weighted isotonic regression per timeframe (pool-adjacent-violators) keeps each session close to its members' previous heights, subject to gaps: 1 unit inside a session and 2 × spacing between sessions. Straightened lines get weight 60. It is greedy and runs forward only; it is not an optimal solver.
- **Constraint vocabulary (layout_constraint, refinement_constraint, layout_action).** `order` (A above B over [from,to)), `straighten` (character, range), `spacing` (0.4–3). Human gestures and agent actions share this one vocabulary, so the agent's actions are ordinary constraints, tagged `by: 'agent'`. A new constraint replaces earlier ones that contradict it.
- **edit_gesture / refinement (instruction spatial).** Drag a line up or down past other lines to create an `order` constraint; its range is the dragged character's current session. Double-click a line to `straighten` it over its continuous presence. Drag vertically on empty space to stretch or compress the spacing, with factor = exp(dy/150).
- **region + sketched_path → human modify.** First drag a rectangle (region), then draw freehand inside it. "Apply bend" adds a sketch: each line that passes through the region is displaced by the sketch's deviation from its own chord, so the displacement is zero at both ends. Sketches persist when the layout is recomputed, can be removed from the list, and move only the lines, not the session boxes.
- **user_layout versions.** v1 is any constraint-based recomputation; v2 is after the first sketch modification. Undo (button or Cmd/Ctrl-Z) keeps earlier versions. `initial_layout_1` is always shown in a "Compare" panel next to the current layout, because the design keeps the two together.
- **agent_trigger (instruction categorical).** Four goal buttons (Fewer crossings, Straighter lines, More compact, Balanced) plus "Run agent". The design gives no trigger, so the run starts when you press the button.
- **model select.** One model call per step. The prompt holds the script summary, the per-timeframe session order, the metrics, the crossing pairs, the constraints already in effect, the agent's earlier actions in this run with their metric outcomes, and the goal. Output is a JSON schema `{action:{type,…}, rationale}`. The action is validated in code (known ids, valid range, characters actually present together); an invalid action gets one retry with the error added to the prompt. The model may return `stop`.
- **Loop stop condition** (the design gives none). A step budget (default 4, range 1–10), a Stop button, or a `stop` action from the model.
- **candidate_layout / suggested_layouts.** The candidate is the latest layout in the run and is shown in the main view (read-only). Every step's layout is added to the gallery, with metrics, the action and the model's rationale. Earlier runs stay in the gallery. Clicking a gallery card in mode 2 previews it.
- **Metrics** (crossings, wiggles, wiggle distance, height) are computed by the layout tool. They are shown in the toolbar and on thumbnails and are given to the model. The design has no evaluation representation; I added them only as display and prompt context, not as a new step.
- **Process 3.** The chosen layout comes only from `suggested_layouts`, as the design says, so mode 3 asks you to run the agent first. Refinement reuses the process 1 gestures. `final_storyline` exists once a sketch is applied in mode 3. Export produces SVG and JSON.
- **Connections.** The three processes are three tabs of one page that share `story_script`. Loading a new script resets everything, which covers "process 1 continues from process 2 through story_script". Mode 2 starts from `user_layout` (v2 when there is one, otherwise the initial layout). Sketches already in the user's layout are kept in agent candidates.

## Stack and other choices
- Node 20 with zero npm dependencies: a `node:http` server, vanilla ES modules and string-built SVG. Tests use `node --test`.
- Model provider: `server/model.mjs#callModel` spawns `claude -p --output-format json --json-schema … --tools "" --model sonnet`, with `CLAUDECODE` removed from the environment, and reads `structured_output`. It is the only place a provider is named. Calls time out after 120 s.
- No persistence beyond saving the script in localStorage.
- Layout: three tab modes in the header; a left sidebar with the script editor, the constraint list and the sketch list; a central SVG canvas with a one-line toolbar and a status bar; a right panel for comparison, agent controls and the gallery. Blue accent; agent-made constraints are marked in purple.
- The step labels in badges (e.g. `user_layout_2`, `candidate_layout_1`) use the design identifiers, so you can trace each view back to the design.

## Verification
- `npm test`: 8 tests pass (validation, layout invariants, gesture translation, straightening, action validation, sketch, prompt).
- A headless Chromium walkthrough reached every transformation: initial layout, drag, double-click, region, sketch, apply; then goal, a 2-step agent run with real `claude` calls (about 7 s each), the gallery; then choose, refine drag. It logged no page errors. A bug it found is fixed: the toolbar wrapped to two lines and shifted the canvas mid-gesture.

## Did the design remind me of a published system?
Yes. The design (a storyline script, an automatic layout, spatial edit gestures translated into layout constraints, region selection with sketched paths, then a model that repeatedly *selects layout actions* which a tool executes into a gallery of suggested layouts, and finally the human picks and refines one) strongly reminded me of **PlotThread** (Tang et al., IEEE VIS 2020). PlotThread is a storyline authoring tool in which a reinforcement-learning agent co-creates layouts with the user. It builds on **iStoryline** (Tang et al., 2018), which offers interactive, sketch-based editing of storyline layouts on top of an optimization pipeline (ordering, alignment, compaction).

Choices that came from that knowledge rather than from the design:
- Reading the design as a storyline visualization at all, and modelling `story_script` as characters plus sessions over timeframes.
- The ordering-then-alignment/compaction structure of the layout engine (barycentric ordering, straightening, spacing), and the metrics I chose: crossings, wiggles and compactness.
- The gesture set (drag lines to reorder, straighten lines, change spacing, bend lines along a sketched path inside a region) and treating gestures as constraints for the optimizer.
- Giving the agent a small discrete action space made of the same constraint types the user creates, and executing its actions step by step into a gallery of intermediate layouts.
- The agent goals (fewer crossings, straighter lines, compactness).

The original PlotThread agent is a trained RL policy. Here `[model select]` is an LLM call through the Claude Code CLI, as the experiment instructions require. I did not reproduce any PlotThread code, look, or datasets.
